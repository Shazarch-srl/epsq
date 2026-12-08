/**
 * Editing: change sets from draft to commit. Each call is one transaction that loads the
 * change set (locked), asks @epsq/core whether the step is allowed, and persists the result.
 */
import {
  type Agent,
  addSource,
  appendOperation,
  type ChangeSet,
  type ChangeSetComparison,
  type ChangeSetStatus,
  collectBuildingParts,
  collectCreations,
  collectEdits,
  collectMerges,
  collectReshapes,
  collectSplits,
  commit,
  createChangeSet,
  type FeatureVersionRecord,
  featureObjectids,
  markValidated,
  type Operation,
  type ProvDocument,
  parseOperation,
  reject,
  type Source,
  toProvJson,
} from "@epsq/core";
import {
  buildingPartsPlan,
  buildingPartsSource,
  type ChangeSetSummary,
  classesOf,
  compareChangeSet,
  type FeatureVersion,
  featureHistory,
  findOrCreateModel,
  findOrCreatePerson,
  insertChangeSet,
  insertOperation,
  insertSource,
  linkSource,
  listChangeSets,
  listFindings,
  listSources,
  loadChangeSet,
  partsAround,
  propertyNamesOf,
  provChangeSets,
  type Queryable,
  readGeometryTree,
  replaceFindings,
  type StoredFinding,
  setChangeSetStatus,
  waiveFinding,
  withChanges,
  writeCommit,
} from "@epsq/db";
import type { GeometryTree, Vec2 } from "@epsq/geometry";
import { type Registry, referencesIn } from "@epsq/schema";
import {
  type Finding,
  footingOf,
  type GroundUnder,
  isBlocking,
  isWaivable,
  type OpenDraft,
  outlinesOf,
  type Profile,
  profilePartProperties,
  standingIn,
  validateChangeSet,
} from "@epsq/validation";
import type { Outcome, Transact } from "./transaction.ts";

export interface ChangeSetView {
  readonly changeSet: ChangeSet;
  readonly findings: readonly (StoredFinding & {
    readonly waivable: boolean;
    /** Whether it prevents the commit, under the project's profile. */
    readonly blocking: boolean;
  })[];
}

/**
 * Who makes a draft change: a person by name, or a language model working for one
 * (ADR-0014). Only a person commits, rejects or waives.
 */
export type Actor = string | ModelActor;

export interface ModelActor {
  /** The identified person who asked the model. */
  readonly person: string;
  readonly provider: string;
  /** The exact model id. */
  readonly model: string;
  /** The person's request in their words, recorded with every operation (ADR-0007). */
  readonly instruction: string;
}

/** Everything the editing routes can do; `person` is the identified person's name. */
export interface Editing {
  sources(): Promise<Outcome<Source[]>>;
  createSource(person: string, source: Omit<Source, "id">): Promise<Outcome<Source>>;
  changeSets(status?: ChangeSetStatus): Promise<Outcome<ChangeSetSummary[]>>;
  changeSet(id: string): Promise<Outcome<ChangeSetView>>;
  /** What the change set's review compares: values when it was opened, and now (R4). */
  comparison(id: string, reviewer: string | undefined): Promise<Outcome<ChangeSetComparison>>;
  create(actor: Actor, intent: string): Promise<Outcome<ChangeSetView>>;
  addSource(actor: Actor, id: string, sourceId: string): Promise<Outcome<ChangeSetView>>;
  append(actor: Actor, id: string, name: string, params: unknown): Promise<Outcome<ChangeSetView>>;
  /** Append operations in order, in one transaction: all of them, or none when one is invalid. */
  appendAll(
    actor: Actor,
    id: string,
    operations: readonly { readonly name: string; readonly params: unknown }[],
  ): Promise<Outcome<ChangeSetView>>;
  validate(actor: Actor, id: string): Promise<Outcome<ChangeSetView>>;
  commit(
    person: string,
    id: string,
  ): Promise<
    Outcome<
      ChangeSetView & {
        readonly versions: readonly FeatureVersion[];
        readonly created: readonly { readonly objectid: string; readonly id: number }[];
      }
    >
  >;
  reject(person: string, id: string): Promise<Outcome<ChangeSetView>>;
  waive(person: string, findingId: string, reason: string): Promise<Outcome<{ id: string }>>;
  history(objectid: string): Promise<Outcome<FeatureVersionRecord[]>>;
  /** The ledger as PROV-JSON: one committed change set, or every one that changed a feature. */
  prov(
    query: { readonly changeSetId: string } | { readonly objectid: string },
  ): Promise<Outcome<ProvDocument>>;
}

export function createEditing(deps: {
  readonly registry: Registry;
  /** The project's completeness profile (NO_PROFILE when it has none). */
  readonly profile: Profile;
  readonly transact: Transact;
  readonly newId: () => string;
  readonly now: () => Date;
  /**
   * Whether the `epsq` ledger can be read (default true). A 3DCityDB without it is browsed
   * read-only: no change sets or sources, and versions without a change set.
   */
  readonly ledger?: boolean;
  /** The terrain along outlines in the database CRS, where a layer covers them (ADR-0021). */
  readonly groundUnder?: (
    outlines: readonly (readonly Vec2[])[],
  ) => Promise<GroundUnder | undefined>;
}): Editing {
  const { registry, profile, transact, newId, now } = deps;
  /** The terrain under each tree that stands on a footing, by objectid. */
  const groundOf = async (trees: readonly GeometryTree[]) => {
    const ground = new Map<string, GroundUnder>();
    if (deps.groundUnder === undefined) return ground;
    for (const tree of trees) {
      const footing = footingOf(tree);
      const reading = footing && (await deps.groundUnder(outlinesOf(footing)));
      if (reading !== undefined) ground.set(tree.objectid, reading);
    }
    return ground;
  };
  const partVia = profilePartProperties(registry, profile);
  const ledger = deps.ledger ?? true;

  /** Load a change set locked for this transaction, run a step on it, answer its view. */
  const step = <T extends object = Record<string, never>>(
    id: string,
    work: (tx: Queryable, changeSet: ChangeSet) => Promise<Outcome<T>>,
  ) =>
    transact(async (tx): Promise<Outcome<ChangeSetView & T>> => {
      if (!UUID.test(id)) return notFound("changeSet");
      const changeSet = await loadChangeSet(tx, id, { lock: true });
      if (changeSet === undefined) return notFound("changeSet");
      const done = await work(tx, changeSet);
      if (!done.ok) return done;
      return ok({ ...(await view(tx, id, profile)), ...done.value });
    });

  /** One step appending `operations`, so a large import loads the change set once. */
  const appendAll = (
    actor: Actor,
    id: string,
    operations: readonly { readonly name: string; readonly params: unknown }[],
  ) =>
    step(id, async (tx, loaded) => {
      const agent = await agentOf(tx, actor);
      let changeSet = loaded;
      const appended: Operation[] = [];
      for (const { name, params } of operations) {
        const parsed = parseOperation(name, params);
        if (!parsed.ok) {
          return invalid(
            parsed.error.code === "unknown-operation"
              ? `There is no operation called ${parsed.error.name}.`
              : parsed.error.message,
          );
        }
        if (parsed.value.name === "add-building-parts") {
          const source = await buildingPartsSource(tx, parsed.value.params.baseVersion);
          if (!source.ok) return invalid(source.problem);
          const checked = buildingPartsPlan(source.snapshot, parsed.value.params);
          if (!checked.ok) return invalid(checked.problem);
          const edits = collectEdits(changeSet.operations);
          const editedWall = checked.plan.ended.find((id) => edits.has(id));
          if (editedWall !== undefined) {
            return invalid(
              `The virtual division replaces ${editedWall}, which also has attribute edits in this change set.`,
            );
          }
        }
        const next = appendOperation(
          changeSet,
          {
            name,
            params:
              typeof actor === "string"
                ? { ...parsed.value.params }
                : {
                    ...parsed.value.params,
                    instruction: actor.instruction,
                    requestedBy: actor.person,
                  },
            agentId: agent.id,
          },
          now(),
        );
        if (!next.ok) return frozen(changeSet);
        const operation = next.value.operations.at(-1);
        if (operation === undefined) throw new Error("appendOperation added no operation");
        appended.push(operation);
        changeSet = next.value;
      }
      if (appended.length === 0) return ok({});
      await reopen(tx, loaded);
      for (const operation of appended) await insertOperation(tx, id, operation);
      return ok({});
    });

  return {
    sources: () => (ledger ? transact(async (tx) => ok(await listSources(tx))) : none()),

    createSource: (person, source) =>
      transact(async (tx) => {
        await findOrCreatePerson(tx, person);
        if (source.title.trim() === "") return invalid("A source needs a title.");
        return ok(await insertSource(tx, { ...source, title: source.title.trim() }));
      }),

    changeSets: (status) =>
      ledger ? transact(async (tx) => ok(await listChangeSets(tx, status))) : none(),

    changeSet: (id) =>
      !ledger || !UUID.test(id)
        ? Promise.resolve(notFound("changeSet"))
        : transact(async (tx) => {
            if ((await loadChangeSet(tx, id)) === undefined) return notFound("changeSet");
            return ok(await view(tx, id, profile));
          }),

    comparison: (id, reviewer) =>
      !ledger || !UUID.test(id)
        ? Promise.resolve(notFound("changeSet"))
        : transact(async (tx) => {
            const changeSet = await loadChangeSet(tx, id);
            if (changeSet === undefined) return notFound("changeSet");
            return ok(await compareChangeSet(tx, registry, changeSet, reviewer, profile.codeLists));
          }),

    create: (actor, intent) =>
      transact(async (tx) => {
        const author = await agentOf(tx, actor);
        const created = createChangeSet({ id: newId(), intent, authorId: author.id }, now());
        if (!created.ok) return invalid("Say what this change set is for: the intent is required.");
        await insertChangeSet(tx, created.value);
        return ok(await view(tx, created.value.id, profile));
      }),

    addSource: (actor, id, sourceId) =>
      step(id, async (tx, changeSet) => {
        await agentOf(tx, actor);
        if (!UUID.test(sourceId)) return invalid("Unknown source.");
        const next = addSource(changeSet, sourceId);
        if (!next.ok) return frozen(changeSet);
        if (next.value === changeSet) return ok({});
        await reopen(tx, changeSet);
        const exists = await tx.query("select 1 from epsq.source where id = $1", [sourceId]);
        if (exists.rows.length === 0) return invalid("Unknown source.");
        await linkSource(tx, id, sourceId);
        return ok({});
      }),

    append: (actor, id, name, params) => appendAll(actor, id, [{ name, params }]),

    appendAll: (actor, id, operations) => appendAll(actor, id, operations),

    validate: (actor, id) =>
      step(id, async (tx, changeSet) => {
        await agentOf(tx, actor);
        if (changeSet.status === "committed" || changeSet.status === "rejected") {
          return frozen(changeSet);
        }
        await reopen(tx, changeSet);
        const draft: ChangeSet = { ...changeSet, status: "draft" };
        const edits = collectEdits(draft.operations);
        // Features whose shape the change set replaces: their stored geometry tells the
        // defects they already had from those the change makes.
        const reshaped = [
          ...new Set([
            ...collectReshapes(draft.operations).keys(),
            ...collectSplits(draft.operations).keys(),
            ...[...collectMerges(draft.operations).values()].flatMap((m) => [
              m.feature.objectid,
              ...m.merged,
            ]),
          ]),
        ];
        const objectids = [...new Set([...edits.keys(), ...reshaped])];
        const partsOf = await partsAround(tx, objectids, partVia);
        // Features the edits refer to (a group's members) must be current too.
        const referenced = [...edits.values()].flatMap((properties) =>
          [...properties.values()].flat().flatMap((v) => referencesIn(registry, v)),
        );
        const around = [
          ...new Set([
            ...objectids,
            ...partsOf.keys(),
            ...[...partsOf.values()].flat().map((p) => p.objectid),
            ...referenced,
          ]),
        ];
        const classOf = await classesOf(tx, around);
        const propertiesOf = await propertyNamesOf(tx, around);
        const stored = await storedTrees(tx, reshaped);
        const findings = validateChangeSet(registry, draft, classOf, {
          profile,
          propertiesOf,
          partsOf,
          openDrafts: await openDrafts(tx, id),
          currentSince: await currentSince(tx, objectids),
          stored,
          ground: await groundOf(standingIn(draft)),
          storedGround: await groundOf(stored),
        });
        const waived = new Set(
          (await listFindings(tx, id)).filter((f) => f.status === "waived").map(findingKey),
        );
        const fresh = findings.filter((f) => !waived.has(findingKey(f)));
        await replaceFindings(tx, id, fresh, now());
        const validated = markValidated(draft, fresh.filter((f) => isBlocking(f, profile)).length);
        if (validated.ok) await setChangeSetStatus(tx, id, "validated");
        return ok({});
      }),

    commit: (person, id) =>
      step(id, async (tx, changeSet) => {
        const committer = await findOrCreatePerson(tx, person);
        const allowed = commit(changeSet, committer, now());
        if (!allowed.ok) return commitRefused(allowed.error.code);
        const edits = collectEdits(changeSet.operations);
        const creations = [...collectCreations(changeSet.operations).values()];
        const extensions = collectBuildingParts(changeSet.operations);
        const reshapes = [...collectReshapes(changeSet.operations)].flatMap(([id, feature]) =>
          extensions.has(id) ? [] : [feature],
        );
        const splits = [...collectSplits(changeSet.operations).values()];
        const merges = [...collectMerges(changeSet.operations).values()];
        if (
          edits.size === 0 &&
          creations.length === 0 &&
          extensions.size === 0 &&
          reshapes.length === 0 &&
          splits.length === 0 &&
          merges.length === 0
        ) {
          return commitRefused("no-operations");
        }
        const written = await writeCommit(tx, registry, {
          changeSetId: id,
          intent: changeSet.intent,
          committer: { id: committer.id, name: committer.name },
          edits,
          creations,
          buildingParts: [...extensions.values()],
          reshapes,
          splits,
          merges,
          now: now(),
        });
        if (!written.ok) {
          const e = written.error;
          if (e.code === "invalid-edit" || e.code === "invalid-creation") {
            return {
              ok: false,
              status: 422,
              error:
                e.code === "invalid-creation" ? e.message : "An edit no longer fits the schema.",
              details: e,
            };
          }
          if (e.code === "objectid-taken") {
            return {
              ok: false,
              status: 409,
              error: "A new feature's identifier is already used by a current feature.",
              details: e,
            };
          }
          return {
            ok: false,
            status: 409,
            error: "Some features changed since this change set was validated. Validate it again.",
            details: e,
          };
        }
        return ok({
          versions: written.versions,
          created: written.created,
          terminated: written.terminated,
        });
      }),

    reject: (person, id) =>
      step(id, async (tx, changeSet) => {
        await findOrCreatePerson(tx, person);
        const next = reject(changeSet);
        if (!next.ok) return frozen(changeSet);
        await setChangeSetStatus(tx, id, "rejected");
        return ok({});
      }),

    waive: (person, findingId, reason) =>
      transact(async (tx) => {
        const waiver: Agent = await findOrCreatePerson(tx, person);
        if (reason.trim() === "") return invalid("Say why this finding is accepted.");
        if (!UUID.test(findingId)) return notFound("finding");
        const found = await tx.query<{ rule_id: string }>(
          "select rule_id from epsq.finding where id = $1",
          [findingId],
        );
        const ruleId = found.rows[0]?.rule_id;
        if (ruleId === undefined) return notFound("finding");
        if (!isWaivable({ ruleId })) {
          return { ok: false, status: 409, error: "This finding cannot be accepted: fix it." };
        }
        const waived = await waiveFinding(tx, findingId, reason.trim(), waiver.id, now());
        if (!waived) {
          return { ok: false, status: 409, error: "This finding is no longer open." };
        }
        return ok({ id: findingId });
      }),

    history: (objectid) =>
      transact(async (tx) => {
        const versions = await featureHistory(tx, objectid, ledger);
        if (versions.length === 0) return notFound("feature");
        return ok(await withChanges(tx, registry, versions, profile.codeLists));
      }),

    prov: (query) =>
      transact(async (tx) => {
        if ("changeSetId" in query && !UUID.test(query.changeSetId)) return notFound("changeSet");
        const changeSets = ledger ? await provChangeSets(tx, query) : [];
        if ("changeSetId" in query && changeSets.length === 0) return notFound("changeSet");
        return ok(toProvJson(changeSets));
      }),
  };
}

/** An empty list: what a database without the ledger has recorded. */
const none = <T>() => Promise.resolve(ok<T[]>([]));

/** The acting agent; a model is registered together with the person it works for. */
async function agentOf(tx: Queryable, actor: Actor): Promise<Agent> {
  if (typeof actor === "string") return findOrCreatePerson(tx, actor);
  await findOrCreatePerson(tx, actor.person);
  return findOrCreateModel(tx, actor.provider, actor.model);
}

/** The other open change sets and the features each edits, creates or reshapes (ADR-0010). */
async function openDrafts(tx: Queryable, except: string): Promise<OpenDraft[]> {
  const open = [...(await listChangeSets(tx, "draft")), ...(await listChangeSets(tx, "validated"))];
  const drafts: OpenDraft[] = [];
  for (const summary of open.filter((c) => c.id !== except)) {
    const other = await loadChangeSet(tx, summary.id);
    if (other === undefined) continue;
    const trees = [
      ...collectCreations(other.operations).values(),
      ...collectReshapes(other.operations).values(),
      ...[...collectSplits(other.operations).values()].flatMap((s) => [s.feature, ...s.pieces]),
      ...[...collectMerges(other.operations).values()].map((m) => m.feature),
    ];
    drafts.push({
      id: other.id,
      intent: other.intent,
      author: summary.authorName,
      objectids: new Set([
        ...collectEdits(other.operations).keys(),
        ...trees.flatMap(featureObjectids),
        ...[...collectMerges(other.operations).values()].flatMap((m) => m.merged),
      ]),
    });
  }
  return drafts;
}

/** The stored geometry of the current versions of `objectids`; one at a time on `tx`. */
async function storedTrees(tx: Queryable, objectids: readonly string[]): Promise<GeometryTree[]> {
  const trees: GeometryTree[] = [];
  for (const objectid of objectids) {
    const tree = await readGeometryTree(tx, objectid);
    if (tree !== undefined) trees.push(tree);
  }
  return trees;
}

/** When each feature's current version was committed. */
async function currentSince(
  tx: Queryable,
  objectids: readonly string[],
): Promise<Map<string, string>> {
  const { rows } = await tx.query<{ objectid: string; since: Date }>(
    `select objectid, creation_date as since from citydb.feature
      where objectid = any($1) and termination_date is null and creation_date is not null`,
    [objectids],
  );
  return new Map(rows.map((r) => [r.objectid, new Date(r.since).toISOString()]));
}

/** Steps that change a validated change set make it a draft again first (ledger trigger). */
async function reopen(tx: Queryable, changeSet: ChangeSet) {
  if (changeSet.status === "validated") await setChangeSetStatus(tx, changeSet.id, "draft");
}

async function view(tx: Queryable, id: string, profile: Profile): Promise<ChangeSetView> {
  const changeSet = await loadChangeSet(tx, id);
  if (changeSet === undefined) throw new Error(`Change set ${id} vanished`);
  const findings = await listFindings(tx, id);
  return {
    changeSet,
    findings: findings.map((f) => ({
      ...f,
      waivable: isWaivable(f),
      blocking: isBlocking(f, profile),
    })),
  };
}

/** Same rule, feature and details: a waiver covers the finding in later runs too. */
const findingKey = (f: Pick<Finding, "ruleId" | "ruleVersion" | "objectid" | "details">) =>
  canonical([f.ruleId, f.ruleVersion, f.objectid ?? null, f.details]);

/** JSON with object keys sorted: jsonb does not keep the order details were written in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function commitRefused(code: string): Outcome<never> {
  const messages: Record<string, string> = {
    "not-validated": "Validate the change set before committing it.",
    "no-operations": "This change set changes nothing yet.",
    "no-sources": "Add at least one source before committing.",
    "committer-not-person": "Only a person can commit.",
  };
  return {
    ok: false,
    status: 409,
    error: messages[code] ?? "This change set cannot be committed.",
  };
}

const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const invalid = (error: string): Outcome<never> => ({ ok: false, status: 400, error });
/** What a 404 names, and how a person gets back to something that exists. */
const missing = {
  changeSet: "No change set has this id: it was discarded. Open one from the change sets list.",
  finding: "No finding has this id: validate the change set again to see its current findings.",
  feature: "No feature has this identifier in the model: check it, or search by name.",
} as const;
const notFound = (what: keyof typeof missing): Outcome<never> => ({
  ok: false,
  status: 404,
  error: missing[what],
});
const frozen = (changeSet: ChangeSet): Outcome<never> => ({
  ok: false,
  status: 409,
  error: `This change set is ${changeSet.status} and can no longer change.`,
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
