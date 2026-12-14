/**
 * The `propose` MCP tool: operations a model proposes, written as a draft change set that a
 * person reviews and commits in the editor (ADR-0007).
 */
import {
  changedMembers,
  GROUP,
  groupOperations,
  groupProblem,
  membersOfValues,
  membersOperation,
  membersProblem,
  parseOperation,
  SOURCE_KINDS,
  type SourceKind,
} from "@epsq/core";
import {
  buildBuilding,
  type NewFeature,
  SURFACE_CLASSES,
  toFootprint,
  type Vec2,
} from "@epsq/geometry";
import type { Editing, ModelActor } from "../../editing.ts";
import {
  type Proposed,
  parseRoof,
  proposedMerge,
  proposedRoof,
  proposedSplit,
  proposedSurfaceClasses,
  type ReshapeDeps,
} from "../reshaping.ts";
import { fail, isRecord, list, ok, summary, type Tool, type ToolDeps, text } from "../tool.ts";

/** `propose`: a draft change set of operations, for a person to review and commit (ADR-0007). */
export function proposeTool(deps: ToolDeps, editing: Editing): Tool {
  return {
    name: "propose",
    title: "Propose a change set",
    description:
      "Write a draft change set for the person you work for: property edits as domain " +
      "operations (set-property, revert-property), new buildings from a footprint, heights " +
      "and a roof type, and current parts or buildings reshaped keeping their objectid: a " +
      "roof corrected, one split in two along a cut, two or more merged into one, or " +
      "surfaces given another class. Read " +
      "a feature's footprint with explain first. It is validated and its findings returned. " +
      "It is never committed: the " +
      "person reviews and commits it in the EPSq editor. Give the exact model id you are, " +
      "the person's request word for word, and the source of the information. Set a value " +
      "only where the source states it, and say where in each set-property's evidence; " +
      "leave out the features it says nothing about.",
    inputSchema: {
      type: "object",
      required: ["model", "instruction", "intent", "source"],
      properties: {
        model: {
          type: "object",
          required: ["provider", "id"],
          properties: {
            provider: { type: "string", description: "e.g. anthropic, openai, local" },
            id: { type: "string", description: "The exact model id." },
          },
        },
        instruction: { type: "string", description: "The person's request, word for word." },
        intent: { type: "string", description: "What the change set is for, in one sentence." },
        source: {
          description: "Where the information comes from: an existing source id, or a new one.",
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
        operations: {
          type: "array",
          items: {
            type: "object",
            required: ["name", "params"],
            properties: {
              name: { enum: ["set-property", "revert-property"] },
              params: {
                type: "object",
                description:
                  "set-property: {objectids, property, values: [{type, value, qualifiers?}], " +
                  "evidence}, where evidence says where the source states these values for " +
                  "these features (a record, a page, a passage), one operation per place; " +
                  "revert-property: {objectids, property}.",
              },
            },
          },
        },
        buildings: {
          type: "array",
          items: {
            type: "object",
            required: ["footprint", "baseHeight", "eavesHeight", "roof"],
            properties: {
              objectid: { type: "string" },
              footprint: {
                type: "array",
                description: "Outline corners [x, y] in the database CRS, not closed.",
                items: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
              },
              baseHeight: { type: "number", description: "Ground elevation, metres." },
              eavesHeight: { type: "number", description: "Wall height above the ground." },
              roof: { enum: ["flat", "shed", "gable", "hip"] },
              ridgeHeight: { type: "number", description: "Ridge above the ground (not flat)." },
              ridgeAcross: {
                type: "boolean",
                description: "Gable or shed: turn the roof axis across the footprint.",
              },
              lod: { enum: [1, 2] },
            },
          },
        },
        roofs: {
          type: "array",
          description: "Correct a current part's or building's roof; walls and ground keep theirs.",
          items: {
            type: "object",
            required: ["objectid", "roof", "eavesHeight"],
            properties: {
              objectid: { type: "string" },
              joinCloseCorners: JOIN_SCHEMA,
              roof: { enum: ["flat", "shed", "gable", "hip"] },
              eavesHeight: { type: "number", description: "Wall height above the ground." },
              ridgeHeight: { type: "number", description: "Ridge above the ground (not flat)." },
              ridgeAcross: {
                type: "boolean",
                description: "Gable or shed: turn the roof axis across the footprint.",
              },
            },
          },
        },
        splits: {
          type: "array",
          description:
            "Split a current part, or a building without parts, in two along a straight cut " +
            "crossing its footprint twice. The larger piece keeps the objectid unless " +
            "continuing says otherwise; the other is new, with the same attributes except " +
            "external references.",
          items: {
            type: "object",
            required: ["objectid", "cut", "left", "right"],
            properties: {
              objectid: { type: "string" },
              cut: {
                type: "array",
                description: "Two points [x, y] in the database CRS, outside the footprint.",
                items: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
                minItems: 2,
                maxItems: 2,
              },
              left: ROOF_SCHEMA("The piece left of the cut, walking from its first point."),
              right: ROOF_SCHEMA("The piece right of the cut."),
              continuing: { enum: ["left", "right"] },
              joinCloseCorners: JOIN_SCHEMA,
            },
          },
        },
        groups: {
          type: "array",
          description:
            "Make a group (CityGML CityObjectGroup) of current features: a named feature whose " +
            "members are referenced by objectid and keep their identity.",
          items: {
            type: "object",
            required: ["name", "members"],
            properties: {
              name: { type: "string" },
              members: { type: "array", items: { type: "string" }, minItems: 1 },
              role: { type: "string", description: "What every member is in the group." },
            },
          },
        },
        groupMembers: {
          type: "array",
          description:
            "Change the members of a current group (CityObjectGroup): add current features, " +
            "take members out. The members kept keep their roles; a group keeps at least one.",
          items: {
            type: "object",
            required: ["group"],
            properties: {
              group: { type: "string", description: "The group's objectid." },
              add: { type: "array", items: { type: "string" } },
              remove: { type: "array", items: { type: "string" } },
              role: { type: "string", description: "What every added member is in the group." },
            },
          },
        },
        merges: {
          type: "array",
          description:
            "Merge current parts of one building, or buildings without parts, whose footprints " +
            "share a stretch of wall, into one with a new roof. The largest keeps its objectid " +
            "unless continuing names another; the others end.",
          items: {
            type: "object",
            required: ["objectids", "roof", "eavesHeight"],
            properties: {
              objectids: { type: "array", items: { type: "string" }, minItems: 2 },
              continuing: { type: "string" },
              joinCloseCorners: JOIN_SCHEMA,
              roof: { enum: ["flat", "shed", "gable", "hip"] },
              eavesHeight: { type: "number", description: "Wall height above the ground." },
              ridgeHeight: { type: "number", description: "Ridge above the ground (not flat)." },
              ridgeAcross: {
                type: "boolean",
                description: "Gable or shed: turn the roof axis across the footprint.",
              },
            },
          },
        },
        surfaceClasses: {
          type: "array",
          description:
            "Give boundary surfaces of a current part or building another class, when the " +
            `data classifies them wrongly: ${SURFACE_CLASSES.join(", ")}. Each surface named ` +
            "ends and a new one with a new objectid takes its polygons; the others keep theirs.",
          items: {
            type: "object",
            required: ["objectid", "classes"],
            properties: {
              objectid: { type: "string", description: "The part or building." },
              classes: {
                type: "object",
                description: "The new class of each surface, by the surface's objectid.",
                additionalProperties: { enum: [...SURFACE_CLASSES] },
              },
            },
          },
        },
      },
    },
    access: "draft",
    async call(args) {
      const { person } = deps;
      if (person === undefined) {
        return fail("No person is identified for this request, so nothing can be proposed.");
      }
      const model = isRecord(args.model) ? args.model : {};
      const instruction = text(args.instruction);
      const intent = text(args.intent);
      if (text(model.provider) === "" || text(model.id) === "") {
        return fail("model needs provider and id.");
      }
      if (instruction === "") return fail("instruction is the person's request, word for word.");
      if (intent === "") return fail("intent says what the change set is for.");

      // Check everything before writing, so a mistake leaves no half-made draft behind.
      const collected = await proposedOperations(args, deps, editing);
      if (!collected.ok) return fail(collected.error);
      const { operations } = collected;
      if (operations.length === 0) {
        return fail("Give at least one operation, building, group or reshape.");
      }
      const source = await proposedSource(args.source, person, editing);
      if (!source.ok) return fail(source.error);

      const actor: ModelActor = {
        person,
        provider: text(model.provider),
        model: text(model.id),
        instruction,
      };
      const opened = await editing.create(actor, intent);
      if (!opened.ok) return fail(opened.error);
      const id = opened.value.changeSet.id;
      const linked = await editing.addSource(actor, id, source.id);
      if (!linked.ok) return fail(`The change set ${id} was opened, but: ${linked.error}`);
      const appended = await editing.appendAll(actor, id, operations);
      if (!appended.ok) return fail(`The change set ${id} was opened, but: ${appended.error}`);
      const validated = await editing.validate(actor, id);
      if (!validated.ok) return fail(validated.error);
      return ok({
        ...summary(validated.value, person),
        operations: validated.value.changeSet.operations.length,
        created: operations.flatMap((o) =>
          o.name === "create-feature"
            ? [(o.params as { feature: NewFeature }).feature.objectid]
            : o.name === "split-feature"
              ? (o.params as { pieces: NewFeature[] }).pieces.map((p) => p.objectid)
              : [],
        ),
      });
    },
  };
}

/** Operations a tool call proposes, or what is wrong with them. */
type Collected =
  | { readonly ok: true; readonly operations: readonly Proposal[] }
  | { readonly ok: false; readonly error: string };

/** An operation by name, its parameters checked when the change set takes it. */
interface Proposal {
  readonly name: string;
  readonly params: unknown;
}

/** Every operation the call's arguments ask for, in the order the tool documents them. */
async function proposedOperations(
  args: Record<string, unknown>,
  deps: ToolDeps,
  editing: Editing,
): Promise<Collected> {
  const reshapeDeps: ReshapeDeps = {
    current: async (objectid) => {
      const history = await editing.history(objectid);
      const id = history.ok
        ? history.value.find((v) => v.terminationDate === undefined)?.id
        : undefined;
      const feature = id === undefined ? undefined : await deps.store.getFeature(id);
      return id === undefined || feature === undefined
        ? undefined
        : { id, className: feature.className };
    },
    surfaces: (id) => deps.store.surfaces(id),
    shell: (id) => deps.store.shell(id),
    newId: deps.newId,
  };
  const operations: Proposal[] = [];
  for (const collect of [
    () => propertyEdits(args.operations),
    () => newBuildings(args.buildings, deps.newId),
    () => newGroups(args.groups, deps.newId),
    () => memberChanges(args.groupMembers, deps.store, reshapeDeps),
    () => reshapes(args, reshapeDeps),
  ]) {
    const collected = await collect();
    if (!collected.ok) return collected;
    operations.push(...collected.operations);
  }
  return { ok: true, operations };
}

/** `operations`: property edits, parsed as the change set will take them. */
function propertyEdits(value: unknown): Collected {
  const operations: Proposal[] = [];
  for (const [i, o] of list(value).entries()) {
    const op = isRecord(o) ? o : {};
    const name = text(op.name);
    if (name !== "set-property" && name !== "revert-property") {
      return { ok: false, error: `operations[${i}]: use set-property or revert-property.` };
    }
    const parsed = parseOperation(name, op.params);
    if (!parsed.ok) {
      const problem =
        parsed.error.code === "invalid-params" ? parsed.error.message : "unknown operation";
      return { ok: false, error: `operations[${i}]: ${problem}` };
    }
    if (parsed.value.name === "set-property" && parsed.value.params.evidence === undefined) {
      return {
        ok: false,
        error:
          `operations[${i}]: give evidence, where the source states these values. ` +
          "Leave out the features it says nothing about.",
      };
    }
    operations.push({ name, params: parsed.value.params });
  }
  return { ok: true, operations };
}

/** `buildings`: each created from its footprint, heights and roof. */
function newBuildings(value: unknown, newId: () => string): Collected {
  const operations: Proposal[] = [];
  for (const [i, b] of list(value).entries()) {
    const built = proposedBuilding(b, `epsq-${newId()}`);
    if (!built.ok) return { ok: false, error: `buildings[${i}]: ${built.error}` };
    operations.push({
      name: "create-feature",
      params: {
        feature: built.feature,
        generator: { tool: "epsq propose", version: "1", inputs: b },
      },
    });
  }
  return { ok: true, operations };
}

/** `groups`: each a new group of current features. */
function newGroups(value: unknown, newId: () => string): Collected {
  const operations: Proposal[] = [];
  for (const [i, g] of list(value).entries()) {
    const v = isRecord(g) ? g : {};
    const group = {
      objectid: `epsq-${newId()}`,
      name: text(v.name),
      members: list(v.members).map(text),
      role: text(v.role),
    };
    const problem = groupProblem(group);
    if (problem !== undefined) return { ok: false, error: `groups[${i}]: ${problem}` };
    operations.push(...groupOperations(group));
  }
  return { ok: true, operations };
}

/** `groupMembers`: members added to or removed from current groups. */
async function memberChanges(
  value: unknown,
  store: ToolDeps["store"],
  reshapeDeps: ReshapeDeps,
): Promise<Collected> {
  const operations: Proposal[] = [];
  for (const [i, g] of list(value).entries()) {
    const v = isRecord(g) ? g : {};
    const objectid = text(v.group);
    const found = await reshapeDeps.current(objectid);
    const feature = found === undefined ? undefined : await store.getFeature(found.id);
    if (feature === undefined || feature.className !== GROUP.className) {
      return { ok: false, error: `groupMembers[${i}]: ${objectid} is not a current group.` };
    }
    const members = changedMembers(
      membersOfValues(feature.properties.filter((p) => p.name === GROUP.member)),
      { add: list(v.add).map(text), remove: list(v.remove).map(text), role: text(v.role) },
    );
    const problem = membersProblem(members);
    if (problem !== undefined) return { ok: false, error: `groupMembers[${i}]: ${problem}` };
    operations.push(membersOperation(objectid, members));
  }
  return { ok: true, operations };
}

/** `roofs`, `splits`, `merges` and `surfaceClasses`: current features reshaped keeping their objectid. */
async function reshapes(args: Record<string, unknown>, deps: ReshapeDeps): Promise<Collected> {
  const kinds: [string, (value: Record<string, unknown>) => Promise<Proposed>][] = [
    ["roofs", (v) => proposedRoof(deps, v)],
    ["splits", (v) => proposedSplit(deps, v)],
    ["merges", (v) => proposedMerge(deps, v)],
    ["surfaceClasses", (v) => proposedSurfaceClasses(deps, v)],
  ];
  const operations: Proposal[] = [];
  for (const [key, propose] of kinds) {
    for (const [i, value] of list(args[key]).entries()) {
      const proposed = await propose(isRecord(value) ? value : {});
      if (!proposed.ok) return { ok: false, error: `${key}[${i}]: ${proposed.error}` };
      operations.push(proposed.operation);
    }
  }
  return { ok: true, operations };
}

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

/** A proposed building's tree, built by the kernel so its geometry is valid (ADR-0006). */
function proposedBuilding(
  value: unknown,
  fallbackId: string,
): { ok: true; feature: NewFeature } | { ok: false; error: string } {
  const b = isRecord(value) ? value : {};
  const points = list(b.footprint);
  if (!points.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) {
    return { ok: false, error: "footprint lists corners as [x, y]." };
  }
  const footprint = toFootprint(points as Vec2[]);
  if (!footprint.ok)
    return { ok: false, error: footprint.problems.map((p) => p.message).join(" ") };
  const roof = parseRoof(b);
  if (!roof.ok) return roof;
  const built = buildBuilding({
    objectid: text(b.objectid) || fallbackId,
    footprint: footprint.footprint,
    baseHeight: Number(b.baseHeight),
    eavesHeight: roof.eavesHeight,
    lod: b.lod === 1 ? 1 : 2,
    roof: roof.roof,
  });
  return built.ok
    ? { ok: true, feature: built.feature }
    : { ok: false, error: built.problems.map((p) => p.message).join(" ") };
}

/** A roof as `propose` takes it, for a piece of a split. */
const ROOF_SCHEMA = (description: string) => ({
  type: "object",
  description,
  required: ["roof", "eavesHeight"],
  properties: {
    roof: { enum: ["flat", "shed", "gable", "hip"] },
    eavesHeight: { type: "number", description: "Wall height above the ground." },
    ridgeHeight: { type: "number", description: "Ridge above the ground (not flat)." },
    ridgeAcross: {
      type: "boolean",
      description: "Gable or shed: turn the roof axis across the footprint.",
    },
  },
});

/** The person's choice to join footprint corners closer than 1 cm, which the tools refuse. */
const JOIN_SCHEMA = {
  type: "boolean",
  description:
    "Join footprint corners closer than 1 cm, each onto the one before it. Only when the " +
    "person agrees, after an error says corners are closer than 1 cm.",
};
