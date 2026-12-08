/**
 * The MCP endpoint (ADR-0014, docs/architecture/llm-tools.md): JSON-RPC 2.0 over MCP's
 * Streamable HTTP transport, answered with plain JSON (no streaming, no sessions). Tools speak
 * in registry terms and domain operations; writing tools only make draft change sets, which a
 * person reviews and commits in the editor (ADR-0007).
 */
import {
  CONDITION_OPS,
  changedMembers,
  GROUP,
  groupOperations,
  groupProblem,
  MAX_OBJECTIDS,
  MEASURES,
  membersOfValues,
  membersOperation,
  membersProblem,
  type PropertyValue,
  parseFeatureQuery,
  parseOperation,
  type SourceKind,
} from "@epsq/core";
import { buildBuilding, type NewFeature, toFootprint, type Vec2 } from "@epsq/geometry";
import { label, propertyViews } from "@epsq/schema";
import type { Context, Hono } from "hono";
import type { ReadStore } from "./app.ts";
import type { ChangeSetView, Editing, ModelActor } from "./editing.ts";
import {
  draftFootprints,
  type FootprintMapping,
  openFootprints,
  parseFootprintMapping,
  suggestGround,
} from "./footprints.ts";
import {
  draftImport,
  type ObjectMapping,
  parseMapping,
  proposeMapping,
  readImportPackage,
} from "./imports.ts";
import {
  type Proposed,
  parseRoof,
  proposedMerge,
  proposedRoof,
  proposedSplit,
  type ReshapeDeps,
  shapeOf,
} from "./reshaping.ts";

/** Protocol revisions this endpoint speaks, newest first. */
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
/** How many objectids `find` lists; the total is always given. */
const LISTED = 100;

export interface McpDeps {
  readonly version: string;
  readonly store: ReadStore;
  readonly editing?: Editing;
  /** Whether `editing` may write; on a read-only database only `find` and `explain` are offered. */
  readonly writable?: boolean;
  readonly identify: (headers: Headers) => string | undefined;
  /** A fresh unique suffix for objectids of proposed buildings. */
  readonly newId: () => string;
}

/** What a tool call answers: data for the model, or a problem it can fix and retry. */
export type ToolOutcome =
  | { readonly ok: true; readonly value: object }
  | { readonly ok: false; readonly error: string };

export interface Tool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: object;
  readonly readOnly: boolean;
  call(args: Record<string, unknown>, headers: Headers): Promise<ToolOutcome>;
}

/** Mount POST /mcp on `app`. */
export function routeMcp(app: Hono, deps: McpDeps) {
  const tools = toolsFor(deps);
  app.get("/mcp", (c) => c.json({ error: "This endpoint answers POST requests only." }, 405));
  app.post("/mcp", async (c) => {
    if (!sameOrigin(c)) return c.json({ error: "Requests from other origins are refused." }, 403);
    const message: unknown = await c.req.json().catch(() => undefined);
    if (message === undefined) return c.json(rpcError(null, -32700, "Parse error."), 400);
    const answer = await handle(message, tools, deps, c.req.raw.headers);
    return answer === undefined ? c.body(null, 202) : c.json(answer);
  });
}

/** One JSON-RPC message in, its response out (undefined for notifications and responses). */
export async function handle(
  message: unknown,
  tools: readonly Tool[],
  deps: Pick<McpDeps, "version">,
  headers: Headers,
): Promise<object | undefined> {
  if (!isRecord(message) || message.jsonrpc !== "2.0") {
    return rpcError(null, -32600, "Send one JSON-RPC 2.0 message.");
  }
  const { id, method } = message;
  if (id === undefined || typeof method !== "string") return undefined;
  if (typeof id !== "string" && typeof id !== "number") {
    return rpcError(null, -32600, "The id must be a string or a number.");
  }
  const params = isRecord(message.params) ? message.params : {};
  const result = (value: object) => ({ jsonrpc: "2.0", id, result: value });

  switch (method) {
    case "initialize": {
      const asked = params.protocolVersion;
      const known = PROTOCOL_VERSIONS.find((v) => v === asked);
      return result({
        protocolVersion: known ?? PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "epsq", title: "EPSq", version: deps.version },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return result({});
    case "tools/list":
      return result({
        tools: tools.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { readOnlyHint: t.readOnly, destructiveHint: false },
        })),
      });
    case "tools/call": {
      const tool = tools.find((t) => t.name === params.name);
      if (tool === undefined)
        return rpcError(id, -32602, `There is no tool ${String(params.name)}.`);
      const args = isRecord(params.arguments) ? params.arguments : {};
      const outcome = await tool.call(args, headers);
      return result(
        outcome.ok
          ? {
              content: [{ type: "text", text: JSON.stringify(outcome.value) }],
              structuredContent: outcome.value,
            }
          : { content: [{ type: "text", text: outcome.error }], isError: true },
      );
    }
    default:
      return rpcError(id, -32601, `Method ${method} is not supported.`);
  }
}

const INSTRUCTIONS =
  "EPSq edits a CityGML 3.0 city model in 3DCityDB. Use find to locate features and " +
  "explain to read a feature, its history or a class. propose writes a draft change set with " +
  "your operations; it never commits: a person reviews and commits it in the EPSq editor. " +
  "Coordinates are in the database CRS (metres).";

/** The tools, in the order clients show them. Writing tools need the editing service. */
export function toolsFor(deps: McpDeps): Tool[] {
  const { store, editing } = deps;
  const { registry } = store;

  /** A registered class from its qualified name or, when unambiguous, its local name. */
  const resolveClass = (name: unknown): string | undefined => {
    if (typeof name !== "string" || name === "") return undefined;
    if (registry.classes.has(name)) return name;
    const local = name.toLowerCase();
    const matches = [...registry.classes.keys()].filter(
      (k) => k.split(":").at(-1)?.toLowerCase() === local,
    );
    return matches.length === 1 ? matches[0] : undefined;
  };

  const find: Tool = {
    name: "find",
    title: "Find features",
    description:
      "Without arguments: how many current features each class has. Otherwise the current " +
      "features matching every criterion given: a class (e.g. bldg:Building or Building, with " +
      "its subclasses), text (a whole objectid or identifier, or part of a name), attribute " +
      "conditions (e.g. " +
      '{"property": "bldg:function", "op": "=", "value": "31001_1010"}, or ' +
      '{"property": "con:height/con:value", "op": ">", "value": "20"} for a part of a ' +
      "property, or op missing for features without it), measures taken from the geometry " +
      '(e.g. {"measure": "volume", "op": ">", "value": 1000} in cubic metres, which features ' +
      "without a solid never meet), and a box in the database CRS. " +
      `Answers the total (with more: true past ${MAX_OBJECTIDS.toLocaleString("en")}) and up to ${LISTED} features. Read-only.`,
    inputSchema: {
      type: "object",
      properties: {
        class: { type: "string", description: "Class name, qualified or local." },
        text: { type: "string", description: "A whole objectid or identifier, or part of a name." },
        where: {
          type: "array",
          description: "Conditions that must all hold.",
          items: {
            type: "object",
            properties: {
              property: {
                type: "string",
                description: "Qualified property name, or property/part (con:height/con:value).",
              },
              op: { type: "string", enum: [...CONDITION_OPS] },
              value: { type: "string", description: "Not given for present and missing." },
            },
            required: ["property", "op"],
            additionalProperties: false,
          },
        },
        measures: {
          type: "array",
          description: "Conditions on what is measured from the geometry; all must hold.",
          items: {
            type: "object",
            properties: {
              measure: { type: "string", enum: [...MEASURES] },
              op: { type: "string", enum: ["<", "<=", ">", ">="] },
              value: { type: "number", description: "Cubic metres for volume." },
            },
            required: ["measure", "op", "value"],
            additionalProperties: false,
          },
        },
        bbox: {
          type: "array",
          items: { type: "number" },
          minItems: 4,
          maxItems: 4,
          description: "[minX, minY, maxX, maxY] in the database CRS.",
        },
      },
      additionalProperties: false,
    },
    readOnly: true,
    async call(given) {
      // Models often fill optional arguments with "" or null: those are not criteria.
      const args = Object.fromEntries(
        Object.entries(given).filter(([, v]) => v !== "" && v !== null),
      );
      if (Object.keys(args).length === 0) {
        const counts = await store.countByClass();
        return ok({ classes: counts.map((c) => ({ ...c, label: label(c.className) })) });
      }
      const className = args.class === undefined ? undefined : resolveClass(args.class);
      if (args.class !== undefined && className === undefined) {
        return fail(`${String(args.class)} is not a registered class.`);
      }
      const parsed = parseFeatureQuery(
        {
          ...(className === undefined ? {} : { className }),
          text: args.text,
          where: args.where,
          measures: args.measures,
          ...(args.bbox === undefined ? {} : { area: { bbox: args.bbox } }),
        },
        registry,
      );
      if (!parsed.ok) return fail(parsed.error);
      const found = await store.findFeatures(parsed.value, { limit: LISTED, offset: 0 });
      return ok({
        ...(className === undefined ? {} : { class: className, label: label(className) }),
        total: found.total,
        ...(found.more === undefined ? {} : { more: true }),
        features: found.features.map((f) => ({
          objectid: f.objectid,
          class: f.className,
          ...(f.name === undefined ? {} : { name: f.name }),
        })),
      });
    },
  };

  const explain: Tool = {
    name: "explain",
    title: "Explain a feature or a class",
    description:
      "With objectid: the feature's current properties, its shape when it is a part or a " +
      "building (footprint corners in the database CRS, the ground elevation and the eaves and " +
      "ridge heights above it), and its " +
      "history (each version's change " +
      "set intent, who committed it and from which sources). With name: what a class is, its " +
      "superclass and the properties it may have. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        objectid: { type: "string", description: "A feature's objectid." },
        name: { type: "string", description: "A class name, qualified or local." },
      },
      additionalProperties: false,
    },
    readOnly: true,
    async call(args) {
      if (typeof args.objectid === "string" && args.objectid !== "") {
        if (editing === undefined) return fail("Feature history is not available on this server.");
        const history = await editing.history(args.objectid);
        if (!history.ok) return fail(`There is no feature ${args.objectid}.`);
        const current = history.value.find((v) => v.terminationDate === undefined);
        const detail = current === undefined ? undefined : await store.getFeature(current.id);
        // A part's or building's footprint, so a model can place a cut or tell what touches.
        const shape = current === undefined ? undefined : shapeOf(await store.surfaces(current.id));
        return ok({
          objectid: args.objectid,
          ...(detail === undefined
            ? { terminated: true }
            : {
                class: detail.className,
                label: label(detail.className),
                properties: detail.properties.map(compact),
                ...(shape === undefined ? {} : { shape }),
              }),
          history: history.value.map((v) => ({
            from: v.creationDate,
            ...(v.terminationDate === undefined ? {} : { until: v.terminationDate }),
            ...(v.changeSet === undefined
              ? { origin: "the data EPSq started with" }
              : {
                  intent: v.changeSet.intent,
                  committedBy: v.changeSet.committedBy,
                  sources: v.changeSet.sources.map((s) => `${s.title} (${s.kind})`),
                  changed: v.changeSet.properties,
                }),
          })),
        });
      }
      const className = resolveClass(args.name);
      if (className === undefined) return fail("Give an objectid, or a registered class as name.");
      const def = registry.classes.get(className);
      return ok({
        class: className,
        label: label(className),
        description: def?.description,
        superclass: def?.superclass,
        abstract: def?.isAbstract,
        properties: (propertyViews(registry, className) ?? []).map((p) => ({
          name: p.name,
          label: label(p.name),
          ...(p.description === undefined ? {} : { description: p.description }),
        })),
      });
    },
  };

  if (editing === undefined || deps.writable === false) return [find, explain];

  const propose: Tool = {
    name: "propose",
    title: "Propose a change set",
    description:
      "Write a draft change set for the person you work for: property edits as domain " +
      "operations (set-property, revert-property), new buildings from a footprint, heights " +
      "and a roof type, and current parts or buildings reshaped keeping their objectid: a " +
      "roof corrected, one split in two along a cut, or two or more merged into one. Read " +
      "a feature's footprint with explain first. It is validated and its findings returned. " +
      "It is never committed: the " +
      "person reviews and commits it in the EPSq editor. Give the exact model id you are, " +
      "the person's request word for word, and the source of the information.",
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
                  "set-property: {objectids, property, values: [{type, value, qualifiers?}]}; " +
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
                description: "Gable only: the ridge runs across the footprint, not along it.",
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
                description: "Gable only: the ridge runs across the footprint, not along it.",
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
                description: "Gable only: the ridge runs across the footprint, not along it.",
              },
            },
          },
        },
      },
    },
    readOnly: false,
    async call(args, headers) {
      const person = deps.identify(headers);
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
      const operations: { name: string; params: unknown }[] = [];
      for (const [i, o] of list(args.operations).entries()) {
        const op = isRecord(o) ? o : {};
        const name = text(op.name);
        if (name !== "set-property" && name !== "revert-property") {
          return fail(`operations[${i}]: use set-property or revert-property.`);
        }
        const parsed = parseOperation(name, op.params);
        if (!parsed.ok) {
          return fail(
            `operations[${i}]: ${parsed.error.code === "invalid-params" ? parsed.error.message : "unknown operation"}`,
          );
        }
        operations.push({ name, params: parsed.value.params });
      }
      for (const [i, b] of list(args.buildings).entries()) {
        const built = proposedBuilding(b, `epsq-${deps.newId()}`);
        if (!built.ok) return fail(`buildings[${i}]: ${built.error}`);
        operations.push({
          name: "create-feature",
          params: {
            feature: built.feature,
            generator: { tool: "epsq propose", version: "1", inputs: b },
          },
        });
      }
      for (const [i, g] of list(args.groups).entries()) {
        const value = isRecord(g) ? g : {};
        const group = {
          objectid: `epsq-${deps.newId()}`,
          name: text(value.name),
          members: list(value.members).map(text),
          role: text(value.role),
        };
        const problem = groupProblem(group);
        if (problem !== undefined) return fail(`groups[${i}]: ${problem}`);
        operations.push(...groupOperations(group));
      }
      const reshapeDeps: ReshapeDeps = {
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
      for (const [i, g] of list(args.groupMembers).entries()) {
        const value = isRecord(g) ? g : {};
        const objectid = text(value.group);
        const found = await reshapeDeps.current(objectid);
        const feature = found === undefined ? undefined : await store.getFeature(found.id);
        if (feature === undefined || feature.className !== GROUP.className) {
          return fail(`groupMembers[${i}]: ${objectid} is not a current group.`);
        }
        const members = changedMembers(
          membersOfValues(feature.properties.filter((p) => p.name === GROUP.member)),
          {
            add: list(value.add).map(text),
            remove: list(value.remove).map(text),
            role: text(value.role),
          },
        );
        const problem = membersProblem(members);
        if (problem !== undefined) return fail(`groupMembers[${i}]: ${problem}`);
        operations.push(membersOperation(objectid, members));
      }
      const reshapes: [string, (value: Record<string, unknown>) => Promise<Proposed>][] = [
        ["roofs", (v) => proposedRoof(reshapeDeps, v)],
        ["splits", (v) => proposedSplit(reshapeDeps, v)],
        ["merges", (v) => proposedMerge(reshapeDeps, v)],
      ];
      for (const [key, propose] of reshapes) {
        for (const [i, value] of list(args[key]).entries()) {
          const proposed = await propose(isRecord(value) ? value : {});
          if (!proposed.ok) return fail(`${key}[${i}]: ${proposed.error}`);
          operations.push(proposed.operation);
        }
      }
      if (operations.length === 0) {
        return fail("Give at least one operation, building, group or reshape.");
      }
      const source = isRecord(args.source) ? args.source : {};
      let sourceId = text(source.id);
      if (sourceId === "") {
        const kind = source.kind as SourceKind;
        if (!SOURCE_KINDS.includes(kind)) {
          return fail(`source.kind must be one of ${SOURCE_KINDS.join(", ")}.`);
        }
        if (text(source.title) === "") return fail("source.title is required.");
        const created = await editing.createSource(person, {
          kind,
          title: text(source.title),
          ...(text(source.uri) === "" ? {} : { uri: text(source.uri) }),
        });
        if (!created.ok) return fail(created.error);
        sourceId = created.value.id;
      }

      const actor: ModelActor = {
        person,
        provider: text(model.provider),
        model: text(model.id),
        instruction,
      };
      const opened = await editing.create(actor, intent);
      if (!opened.ok) return fail(opened.error);
      const id = opened.value.changeSet.id;
      const linked = await editing.addSource(actor, id, sourceId);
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

  /** GeoJSON footprints become LoD 1 buildings in a draft (docs/architecture/footprint-import.md). */
  const importFootprints = async (
    args: Record<string, unknown>,
    person: string,
    actor: ModelActor,
  ): Promise<ToolOutcome> => {
    const json = typeof args.geojson === "string" ? args.geojson : JSON.stringify(args.geojson);
    const opened = await openFootprints(store, new TextEncoder().encode(json ?? ""));
    if (!opened.ok) return fail([opened.error, ...(opened.details ?? [])].join(" "));
    const { placed, skipped } = opened.value;
    const ground =
      typeof args.ground === "number" || placed.every((p) => p.source.ground !== undefined)
        ? args.ground
        : await suggestGround(store, placed);
    const parsed = parseFootprintMapping({
      include: args.include ?? placed.map((p) => p.source.index),
      height: args.height,
      ...(ground === undefined ? {} : { ground }),
    });
    if (typeof parsed === "string") return fail(parsed);
    const mapping: FootprintMapping = parsed;
    const drafted = await draftFootprints(editing, {
      registry: store.registry,
      actor,
      person,
      ...opened.value,
      fileName: text(args.source) || "GeoJSON footprints",
      mapping,
      intent: text(args.intent),
      newId: deps.newId,
    });
    if (!drafted.ok) {
      const details = Array.isArray(drafted.details) ? drafted.details.map(String) : [];
      return fail([drafted.error, ...details].join(" "));
    }
    return ok({
      skipped,
      ...(mapping.ground === undefined ? {} : { ground: mapping.ground }),
      ...summary(drafted.value, person),
      created: drafted.value.created,
    });
  };

  const mapImport: Tool = {
    name: "map_import",
    title: "Map an import package",
    description:
      "Read an EPSq import package (a ZIP with manifest.json and geometry.glb, as the " +
      "Blender add-on writes it), propose how each object maps to CityGML (a building whose " +
      "triangles become ground, wall, roof and outer ceiling surfaces), and write that as a " +
      "draft change set sourced from the package. Give mapping to choose objects, objectids " +
      "or LoD (2 or 3); without it every object is imported as proposed. Or give geojson " +
      "instead of package: polygons (WGS 84 longitude/latitude, or the EPSG code in the " +
      "file's crs) become LoD 1 buildings, blocks with a flat roof; height is {property} (a " +
      "numeric property of the features) or {value} in metres; ground is the terrain height " +
      "(without it: the lowest corner where every corner has a height, else the ground of the " +
      "features within 100 m); include lists features by position (default: all that can be " +
      "imported); source names the file. Answers what was skipped and why. Never commits.",
    inputSchema: {
      type: "object",
      required: ["model", "instruction"],
      properties: {
        model: {
          type: "object",
          required: ["provider", "id"],
          properties: { provider: { type: "string" }, id: { type: "string" } },
        },
        instruction: { type: "string", description: "The person's request, word for word." },
        intent: { type: "string", description: "What the import is for, in one sentence." },
        package: {
          type: "string",
          contentEncoding: "base64",
          description: "The package file, base64.",
        },
        geojson: {
          type: ["object", "string"],
          description: "Building footprints: a FeatureCollection or Feature, or its text.",
        },
        source: { type: "string", description: "Where the footprints come from: the file name." },
        height: {
          type: "object",
          properties: { property: { type: "string" }, value: { type: "number" } },
        },
        ground: { type: "number" },
        include: { type: "array", items: { type: "integer" } },
        mapping: {
          type: "array",
          items: {
            type: "object",
            required: ["node", "objectid"],
            properties: {
              node: { type: "integer" },
              objectid: { type: "string" },
              lod: { enum: [2, 3] },
            },
          },
        },
      },
    },
    readOnly: false,
    async call(args, headers) {
      const person = deps.identify(headers);
      if (person === undefined) {
        return fail("No person is identified for this request, so nothing can be imported.");
      }
      const model = isRecord(args.model) ? args.model : {};
      const instruction = text(args.instruction);
      if (text(model.provider) === "" || text(model.id) === "")
        return fail("model needs provider and id.");
      if (instruction === "") return fail("instruction is the person's request, word for word.");
      const actor: ModelActor = {
        person,
        provider: text(model.provider),
        model: text(model.id),
        instruction,
      };
      if (args.geojson !== undefined) return importFootprints(args, person, actor);
      if (args.package === undefined) return fail("Give package or geojson.");
      const read = readImportPackage(
        new Uint8Array(Buffer.from(text(args.package), "base64")),
        store.srid,
      );
      if (!read.ok) return fail(`This package cannot be imported: ${read.problems.join(" ")}`);
      const proposals = proposeMapping(read.value, deps.newId);
      let mapping: ObjectMapping[];
      if (args.mapping === undefined) {
        mapping = proposals.flatMap((p) =>
          "objectid" in p.proposal
            ? [{ node: p.node, objectid: p.proposal.objectid, lod: p.proposal.lod }]
            : [],
        );
      } else {
        const parsed = parseMapping(args.mapping);
        if (typeof parsed === "string") return fail(parsed);
        mapping = parsed;
      }
      const drafted = await draftImport(editing, {
        actor,
        person,
        pkg: read.value,
        mapping,
        intent: text(args.intent),
      });
      if (!drafted.ok) return fail(drafted.error);
      return ok({
        objects: proposals,
        ...summary(drafted.value, person),
        created: drafted.value.created,
      });
    },
  };

  return [find, explain, propose, mapImport];
}

/** A draft's state as tools report it. */
function summary(view: ChangeSetView, person: string) {
  const { changeSet, findings } = view;
  return {
    changeSet: { id: changeSet.id, status: changeSet.status, intent: changeSet.intent },
    findings: findings.map((f) => ({
      rule: f.ruleId,
      severity: f.severity,
      message: f.message,
      ...(f.objectid === undefined ? {} : { objectid: f.objectid }),
      blocking: f.blocking,
    })),
    next: `${person} reviews and commits change set ${changeSet.id} in the EPSq editor.`,
  };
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

type Compact = {
  name: string;
  value?: string | number;
  definition?: string;
  feature?: string;
  class?: string;
  children?: Compact[];
};

/**
 * A property value without ids and schema help, to keep answers small; a contained or related
 * feature by its objectid and class, so a model can tell a roof from a wall.
 */
function compact(p: PropertyValue): Compact {
  const feature = p.reference?.kind === "feature" ? p.reference.feature : undefined;
  return {
    name: p.name,
    ...(p.value === undefined ? {} : { value: p.value }),
    ...(p.definition === undefined ? {} : { definition: p.definition }),
    ...(feature === undefined ? {} : { feature: feature.objectid, class: feature.className }),
    ...(p.children.length === 0 ? {} : { children: p.children.map(compact) }),
  };
}

/** Browsers send Origin; a page on another site must not drive the tools (DNS rebinding). */
function sameOrigin(c: Context): boolean {
  const origin = c.req.header("origin");
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === c.req.header("host");
  } catch {
    return false;
  }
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
    ridgeAcross: { type: "boolean", description: "Gable only: the ridge runs across." },
  },
});

/** The person's choice to join footprint corners closer than 1 cm, which the tools refuse. */
const JOIN_SCHEMA = {
  type: "boolean",
  description:
    "Join footprint corners closer than 1 cm, each onto the one before it. Only when the " +
    "person agrees, after an error says corners are closer than 1 cm.",
};

const SOURCE_KINDS: SourceKind[] = ["dataset", "survey", "import", "derived", "manual", "llm"];
const ok = (value: object): ToolOutcome => ({ ok: true, value });
const fail = (error: string): ToolOutcome => ({ ok: false, error });
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const rpcError = (id: string | number | null, code: number, message: string) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});
