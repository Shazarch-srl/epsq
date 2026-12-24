/**
 * The `map_import` MCP tool: an import package, GeoJSON footprints or a CityGML file, written
 * as a draft change set (docs/architecture/imports.md).
 */
import { draftCityGml, inspectionOf, openCityGml, parseCityGmlChoice } from "../../citygml.ts";
import type { Editing, ModelActor } from "../../editing.ts";
import {
  draftFootprints,
  type FootprintMapping,
  openFootprints,
  parseFootprintMapping,
  suggestGround,
} from "../../footprints.ts";
import {
  draftImport,
  type ObjectMapping,
  parseMapping,
  proposeMapping,
  readImportPackage,
} from "../../imports.ts";
import {
  fail,
  isRecord,
  ok,
  summary,
  type Tool,
  type ToolDeps,
  type ToolOutcome,
  text,
} from "../tool.ts";

/** `map_import`: an import package, GeoJSON footprints or a CityGML file, as a draft. */
export function mapImportTool(deps: ToolDeps, editing: Editing): Tool {
  const { store } = deps;
  /** GeoJSON footprints become LoD 1 buildings in a draft (docs/architecture/imports.md). */
  const importFootprints = async (
    args: Record<string, unknown>,
    person: string,
    actor: ModelActor,
  ): Promise<ToolOutcome> => {
    const json = typeof args.geojson === "string" ? args.geojson : JSON.stringify(args.geojson);
    const opened = await openFootprints(store, new TextEncoder().encode(json ?? ""));
    if (!opened.ok) return refusal(opened);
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
    if (!drafted.ok) return refusal(drafted);
    return ok({
      skipped,
      ...(mapping.ground === undefined ? {} : { ground: mapping.ground }),
      ...summary(drafted.value, person),
      created: drafted.value.created,
    });
  };
  /** The features of a CityGML 3.0 file become a draft, with what it leaves out (ADR-0038). */
  const importCityGml = async (
    args: Record<string, unknown>,
    person: string,
    actor: ModelActor,
  ): Promise<ToolOutcome> => {
    const bytes = new TextEncoder().encode(text(args.citygml));
    const opened = await openCityGml(store, bytes, deps.newId);
    if (!opened.ok) return refusal(opened);
    const choice = parseCityGmlChoice({ include: args.include, crs: args.crs });
    if (typeof choice === "string") return fail(choice);
    const fileName = text(args.source) || "CityGML file";
    const drafted = await draftCityGml(editing, store, {
      actor,
      person,
      opened: opened.value,
      fileName,
      choice: { ...choice, intent: text(args.intent) },
    });
    if (!drafted.ok) return refusal(drafted);
    const { features, leftOut } = inspectionOf(store, fileName, opened.value);
    return ok({
      refused: features.filter((f) => f.problem !== undefined),
      leftOut,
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
      "imported); source names the file. Or give citygml: the text of a CityGML 3.0 file, whose " +
      "features are created with their classes, attributes, relationships and geometry; include " +
      "lists top-level features by objectid (default: all that can be imported). A file in " +
      "another CRS than the database is refused; for one whose CRS is not recognized, give crs, " +
      "the database's as EPSG:code, only when the person says the coordinates are in it. " +
      "Answers what was skipped or left out and why. Never commits.",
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
        citygml: { type: "string", description: "The text of a CityGML 3.0 file (GML)." },
        crs: { type: "string", description: "For citygml: the CRS the person confirms." },
        source: { type: "string", description: "Where the data comes from: the file name." },
        height: {
          type: "object",
          properties: { property: { type: "string" }, value: { type: "number" } },
        },
        ground: { type: "number" },
        include: { type: "array", items: { type: ["integer", "string"] } },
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
    access: "draft",
    async call(args) {
      const { person } = deps;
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
      if (args.citygml !== undefined) return importCityGml(args, person, actor);
      if (args.package === undefined) return fail("Give package, geojson or citygml.");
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

/** A refusal with its details as one text for the model. */
function refusal(refused: { readonly error: string; readonly details?: unknown }): ToolOutcome {
  const details = Array.isArray(refused.details) ? refused.details.map(String) : [];
  return fail([refused.error, ...details].join(" "));
}
