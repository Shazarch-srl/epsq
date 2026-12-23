/**
 * `propose` (docs/architecture/llm-tools.md): the changes a model proposes, written as domain
 * operations into a draft change set that a person reviews and commits (ADR-0007, ADR-0036).
 * What it can change is the catalogue in `agent/proposals/`.
 */
import { type Operation, SOURCE_KINDS, type SourceKind } from "@epsq/core";
import type { Editing, ModelActor } from "../../editing.ts";
import { openDraft, WRITER_PROPERTIES, writerOf } from "../drafting.ts";
import { keepPhoto, keepStraight, type Photo } from "../photos.ts";
import { catalogueSchema, proposedOperations } from "../proposals/catalogue.ts";
import type { Proposal, ProposalDeps } from "../proposals/kind.ts";
import { fail, isRecord, ok, summary, type Tool, type ToolDeps, text } from "../tool.ts";

/** `propose`: operations into a new draft, or one still open, validated. */
export function proposeTool(deps: ToolDeps, editing: Editing): Tool {
  return {
    name: "propose",
    title: "Propose changes",
    description:
      "Write changes into a draft change set for the person you work for, as the editor's " +
      "own tools make them: property edits, new buildings, areas, trees and objects, groups " +
      "and their members, current parts or buildings reshaped (roof, split, merge, surface " +
      "classes), doors, windows and textures on walls, a construction's class changed, " +
      "features removed. Give each kind as a list; read footprints and heights with explain first. Without changeSet it opens a new " +
      "draft with intent; with changeSet it adds to that open draft, so one draft can grow " +
      "over several requests. The draft is validated and its findings returned, with the " +
      "steps this call added (draft can undo them). It is never committed: the person reviews " +
      "and commits it in the EPSq editor. Give the exact model id you are, the person's " +
      "request word for word, and the source of the information.",
    inputSchema: {
      type: "object",
      required: ["model", "instruction"],
      properties: {
        ...WRITER_PROPERTIES,
        changeSet: { type: "string", description: "An open draft to add to, by id." },
        intent: {
          type: "string",
          description: "What a new draft is for, in one sentence; not for changeSet.",
        },
        source: {
          description:
            "Where the information comes from: an existing source id, or a new one. Leave it out " +
            "only when a photo given with the request, or an image laid as a texture, is the source.",
          oneOf: [
            { type: "object", required: ["id"], properties: { id: { type: "string" } } },
            {
              type: "object",
              required: ["kind", "title"],
              properties: {
                kind: { enum: SOURCE_KINDS },
                title: { type: "string" },
                uri: { type: "string" },
              },
            },
          ],
        },
        ...catalogueSchema(),
      },
    },
    access: "draft",
    async call(args, photos = []) {
      const writer = writerOf(args, deps.person);
      if (!writer.ok) return fail(writer.error);
      const actor = writer.value;
      const target = await draftTarget(args, editing);
      if (!target.ok) return fail(target.error);

      const drafted = "id" in target ? target.operations : [];
      const collected = await proposedOperations(
        args,
        proposalDeps(deps, { editing, drafted, photos }),
      );
      if (!collected.ok) return fail(collected.error);
      const operations = collected.value;
      if (operations.length === 0) return fail("Give at least one change.");
      const cited = operations.flatMap((o) => o.source ?? []);
      if (args.source !== undefined || !operations.some(bringsSource)) {
        const source = await proposedSource(args.source, actor.person, editing);
        if (!source.ok) return fail(source.error);
        cited.push(source.id);
      }

      const opened =
        "id" in target
          ? { ok: true as const, id: target.id }
          : await newDraft(actor, target.intent, editing);
      if (!opened.ok) return fail(opened.error);
      const { id } = opened;
      const appended = await editing.appendAll(
        actor,
        id,
        operations.map(({ name, params }) => ({ name, params })),
      );
      if (!appended.ok) return fail(`Change set ${id}: ${appended.error}`);
      // Kept once the draft holds what was read from them, so a refusal leaves none behind.
      const kept = await keepImages(operations, actor.person, deps);
      for (const source of new Set([...cited, ...kept.map((k) => k.source)])) {
        const linked = await editing.addSource(actor, id, source);
        if (!linked.ok) return fail(`Change set ${id}: ${linked.error}`);
      }
      const validated = await editing.validate(actor, id);
      if (!validated.ok) return fail(validated.error);
      const added = validated.value.changeSet.operations.slice(-operations.length);
      return ok({
        ...summary(validated.value, actor.person),
        steps: { from: added[0]?.seq, to: added.at(-1)?.seq },
        created: createdBy(operations),
        ...(kept.length === 0
          ? {}
          : { imagesKept: kept.map(({ name, wall }) => ({ name, wall })) }),
      });
    },
  };
}

/** Whether an operation comes with its source: an image on a wall, or a photo to keep there. */
const bringsSource = (o: Proposal) =>
  o.photo !== undefined || o.straight !== undefined || o.source !== undefined;

/**
 * Keep on their walls, in the person's name, the photos the operations were read from and the
 * straight copies they lay; answers each with its source.
 */
async function keepImages(operations: readonly Proposal[], person: string, deps: ToolDeps) {
  const { facades, store } = deps;
  const kept: { readonly name: string; readonly wall: string; readonly source: string }[] = [];
  if (!operations.some((o) => o.photo ?? o.straight)) return kept;
  if (facades === undefined) throw new Error("a server with drafts keeps facade images");
  const keeping = {
    facades,
    toEcef: (points: Parameters<typeof store.transform>[0]) => store.transform(points, "to-ecef"),
  };
  for (const { photo, straight } of operations) {
    if (photo !== undefined) {
      const { source } = await keepPhoto(photo, person, keeping);
      kept.push({ name: photo.photo.name, wall: photo.wall, source: source.id });
    }
    if (straight !== undefined) {
      const { name, source } = await keepStraight(straight, person, keeping);
      kept.push({ name, wall: straight.wall, source: source.id });
    }
  }
  return kept;
}

/** The draft a call adds to, by id, or the intent of the one it opens. */
async function draftTarget(
  args: Readonly<Record<string, unknown>>,
  editing: Editing,
): Promise<
  | { readonly ok: true; readonly id: string; readonly operations: readonly Operation[] }
  | { readonly ok: true; readonly intent: string }
  | { readonly ok: false; readonly error: string }
> {
  const id = text(args.changeSet);
  if (id === "") {
    const intent = text(args.intent);
    return intent === ""
      ? { ok: false, error: "intent says what the new draft is for, or changeSet names one." }
      : { ok: true, intent };
  }
  const open = await openDraft(editing, id);
  return open.ok
    ? { ok: true, id, operations: open.value.changeSet.operations }
    : { ok: false, error: `${open.error} Leave changeSet out to open a new one.` };
}

/** A new draft for `actor`, by its id. */
async function newDraft(actor: ModelActor, intent: string, editing: Editing) {
  const opened = await editing.create(actor, intent);
  return opened.ok
    ? { ok: true as const, id: opened.value.changeSet.id }
    : { ok: false as const, error: opened.error };
}

/**
 * What proposals read the model through: the store, each feature's current version, the
 * operations already in the draft they add to and the photos given with the request.
 */
function proposalDeps(
  deps: ToolDeps,
  call: {
    readonly editing: Editing;
    readonly drafted: readonly Operation[];
    readonly photos: readonly Photo[];
  },
): ProposalDeps {
  const { store, facades } = deps;
  const { editing } = call;
  return {
    store,
    ...call,
    ...(facades === undefined ? {} : { facades }),
    current: async (objectid) => {
      const history = await editing.history(objectid);
      const id = history.ok
        ? history.value.find((v) => v.terminationDate === undefined)?.id
        : undefined;
      const feature = id === undefined ? undefined : await store.getFeature(id);
      return id === undefined || feature === undefined
        ? undefined
        : { id, className: feature.className };
    },
    surfaces: (id) => store.surfaces(id),
    shell: (id) => store.shell(id),
    newId: deps.newId,
  };
}

/** The objectids of the features the operations make. */
function createdBy(operations: readonly Proposal[]): string[] {
  return operations
    .flatMap((o) => {
      const params = isRecord(o.params) ? o.params : {};
      if (o.name === "create-feature") return [objectidOf(params.feature)];
      if (o.name === "split-feature" && Array.isArray(params.pieces)) {
        return params.pieces.map(objectidOf);
      }
      if (o.name === "change-feature-class") return [text(params.newObjectid)];
      // The part the operation adds follows those the draft already added.
      if (o.name === "add-building-parts" && Array.isArray(params.parts)) {
        return [objectidOf(params.parts.at(-1))];
      }
      return [];
    })
    .filter((objectid) => objectid !== "");
}

const objectidOf = (feature: unknown) => (isRecord(feature) ? text(feature.objectid) : "");

/** The source the call names: an existing one by id, or one created for it. */
async function proposedSource(
  value: unknown,
  person: string,
  editing: Editing,
): Promise<
  { readonly ok: true; readonly id: string } | { readonly ok: false; readonly error: string }
> {
  const source = isRecord(value) ? value : {};
  const id = text(source.id);
  if (id !== "") return { ok: true, id };
  const kind = source.kind as SourceKind;
  if (!SOURCE_KINDS.includes(kind)) {
    return { ok: false, error: `source.kind must be one of ${SOURCE_KINDS.join(", ")}.` };
  }
  if (text(source.title) === "") return { ok: false, error: "source.title is required." };
  const created = await editing.createSource(person, {
    kind,
    title: text(source.title),
    ...(text(source.uri) === "" ? {} : { uri: text(source.uri) }),
  });
  return created.ok ? { ok: true, id: created.value.id } : { ok: false, error: created.error };
}
