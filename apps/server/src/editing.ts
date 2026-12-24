/**
 * Editing: change sets from draft to commit. Each call is one transaction that loads the
 * change set (locked), asks @epsq/core whether the step is allowed, and persists the result.
 */
import {
  type Agent,
  addSource,
  appendOperation,
  type ChangeClassParams,
  type ChangeSet,
  type ChangeSetComparison,
  type ChangeSetStatus,
  classChangeConflict,
  classChangeRefusal,
  collectEdits,
  createChangeSet,
  type FeatureVersionRecord,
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
  classChangeSource,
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
  provChangeSets,
  type Queryable,
  removalTree,
  type StoredFinding,
  setChangeSetStatus,
  waiveFindings,
  withChanges,
} from "@epsq/db";
import type { Registry } from "@epsq/schema";
import {
  isBlocking,
  isWaivable,
  kindOf,
  type Profile,
  profilePartProperties,
} from "@epsq/validation";
import { commitDraft } from "./commit-change-set.ts";
import type { Outcome, Transact } from "./transaction.ts";
import { type ValidationDeps, validateDraft } from "./validate-change-set.ts";

export interface ChangeSetView {
  readonly changeSet: ChangeSet;
  readonly findings: readonly (StoredFinding & {
    readonly waivable: boolean;
    /** The same for findings of the same problem, which can be accepted together (`kindOf`). */
    readonly kind: string;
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
  /** Accept open findings with one reason, all of them or none, and validate again. */
  waive(
    person: string,
    id: string,
    findingIds: readonly string[],
    reason: string,
  ): Promise<Outcome<ChangeSetView>>;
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
  readonly groundUnder?: ValidationDeps["groundUnder"];
}): Editing {
  const { registry, profile, transact, newId, now } = deps;
  const validation = {
    registry,
    profile,
    partVia: profilePartProperties(registry, profile),
    now,
    ...(deps.groundUnder === undefined ? {} : { groundUnder: deps.groundUnder }),
  };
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

  /** Validate an open change set again. */
  const recheck = async (tx: Queryable, changeSet: ChangeSet) => {
    await reopen(tx, changeSet);
    await validateDraft(tx, validation, changeSet);
    return ok({});
  };

  /** One step appending `operations`, so a large import loads the change set once. */
  const appendAll = (
    actor: Actor,
    id: string,
    operations: readonly { readonly name: string; readonly params: unknown }[],
  ) => step(id, (tx, loaded) => appendOperations(tx, { registry, actor, loaded, operations, now }));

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
        return isOpen(changeSet) ? recheck(tx, changeSet) : frozen(changeSet);
      }),

    commit: (person, id) =>
      step(id, (tx, changeSet) => commitDraft(tx, { registry, now }, changeSet, person)),

    reject: (person, id) =>
      step(id, async (tx, changeSet) => {
        await findOrCreatePerson(tx, person);
        const next = reject(changeSet);
        if (!next.ok) return frozen(changeSet);
        await setChangeSetStatus(tx, id, "rejected");
        return ok({});
      }),

    waive: (person, id, findingIds, reason) =>
      step(id, async (tx, changeSet) => {
        const waiver = await findOrCreatePerson(tx, person);
        if (!isOpen(changeSet)) return frozen(changeSet);
        if (reason.trim() === "") return invalid("Say why this is accepted.");
        const asked = new Set(findingIds);
        if (asked.size === 0) return invalid("Name the findings to accept.");
        const found = (await listFindings(tx, id)).filter(
          (f) => f.status === "open" && asked.has(f.id),
        );
        if (found.length < asked.size) {
          return conflict(
            "These findings changed in the meantime. Close the change set and open it again to see them.",
          );
        }
        if (!found.every(isWaivable)) {
          return conflict("This finding cannot be accepted: fix it.");
        }
        await waiveFindings(tx, id, [...asked], {
          reason: reason.trim(),
          personId: waiver.id,
          now: now(),
        });
        return recheck(tx, changeSet);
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

/**
 * Append `operations` in order to the loaded change set, recorded for `actor`: all of them,
 * or none when one is invalid or the change set may no longer change.
 */
async function appendOperations(
  tx: Queryable,
  args: {
    readonly registry: Registry;
    readonly actor: Actor;
    readonly loaded: ChangeSet;
    readonly operations: readonly { readonly name: string; readonly params: unknown }[];
    readonly now: () => Date;
  },
): Promise<Outcome<Record<string, never>>> {
  const { registry, actor, loaded, operations, now } = args;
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
    const clash = classChangeConflict(changeSet.operations, parsed.value);
    if (clash !== undefined) return invalid(clash);
    if (parsed.value.name === "remove-feature") {
      const tree = await removalTree(tx, parsed.value.params);
      if (!tree.ok) return invalid(tree.error);
    }
    if (parsed.value.name === "change-feature-class") {
      const problem = await classChangeProblem(tx, registry, parsed.value.params);
      if (problem !== undefined) return invalid(problem);
    }
    if (parsed.value.name === "add-building-parts") {
      const source = await buildingPartsSource(tx, registry, parsed.value.params.baseVersion);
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
  for (const operation of appended) await insertOperation(tx, loaded.id, operation);
  return ok({});
}

/** Why a class change cannot join a change set: its feature changed, or the class does not fit. */
async function classChangeProblem(
  tx: Queryable,
  registry: Registry,
  params: ChangeClassParams,
): Promise<string | undefined> {
  const source = await classChangeSource(tx, params.baseVersion);
  if (source?.objectid !== params.objectid) {
    return "This version of the feature is no longer current: select it again.";
  }
  return classChangeRefusal(registry, source, params);
}

/** The acting agent; a model is registered together with the person it works for. */
async function agentOf(tx: Queryable, actor: Actor): Promise<Agent> {
  if (typeof actor === "string") return findOrCreatePerson(tx, actor);
  await findOrCreatePerson(tx, actor.person);
  return findOrCreateModel(tx, actor.provider, actor.model);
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
      kind: kindOf(f),
      blocking: isBlocking(f, profile),
    })),
  };
}

const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const invalid = (error: string): Outcome<never> => ({ ok: false, status: 400, error });
/** What a 404 names, and how a person gets back to something that exists. */
const missing = {
  changeSet: "No change set has this id: it was discarded. Open one from the change sets list.",
  feature: "No feature has this identifier in the model: check it, or search by name.",
} as const;
const notFound = (what: keyof typeof missing): Outcome<never> => ({
  ok: false,
  status: 404,
  error: missing[what],
});
const conflict = (error: string): Outcome<never> => ({ ok: false, status: 409, error });
const isOpen = ({ status }: ChangeSet) => status === "draft" || status === "validated";
const frozen = (changeSet: ChangeSet) =>
  conflict(`This change set is ${changeSet.status} and can no longer change.`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
