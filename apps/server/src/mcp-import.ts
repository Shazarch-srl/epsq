/**
 * The `map_import` MCP tool: an import package or GeoJSON footprints mapped to CityGML and
 * written as a draft change set (docs/architecture/footprint-import.md).
 */
import type { Editing, ModelActor } from "./editing.ts";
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
  fail,
  isRecord,
  type McpDeps,
  ok,
  summary,
  type Tool,
  type ToolOutcome,
  text,
} from "./mcp-tool.ts";

/** `map_import`: an import package or GeoJSON footprints mapped to CityGML, as a draft. */
export function mapImportTool(deps: McpDeps, editing: Editing): Tool {
  const { store } = deps;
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
  return {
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
}
