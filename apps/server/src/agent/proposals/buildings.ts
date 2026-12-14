/**
 * New buildings a model proposes, built by the kernel from a footprint, heights and a roof,
 * so their geometry is valid and classified (ADR-0006).
 */
import { err, ok } from "@epsq/core";
import { buildBuilding, toFootprint } from "@epsq/geometry";
import { parseRoof } from "../reshaping.ts";
import { text } from "../tool.ts";
import { generatorOf, POINT_SCHEMA, type ProposalKind, points, ROOF_PROPERTIES } from "./kind.ts";

/** `buildings`: each created from its footprint, heights and roof. */
export const BUILDINGS: ProposalKind = {
  key: "buildings",
  schema: {
    type: "array",
    description: "New buildings from a footprint, heights and a roof type.",
    items: {
      type: "object",
      required: ["footprint", "baseHeight", "eavesHeight", "roof"],
      properties: {
        objectid: { type: "string" },
        footprint: {
          type: "array",
          description: "Outline corners [x, y] in the database CRS, not closed.",
          items: POINT_SCHEMA,
        },
        baseHeight: { type: "number", description: "Ground elevation, metres." },
        ...ROOF_PROPERTIES,
        lod: { enum: [1, 2] },
      },
    },
  },
  async propose(item, deps) {
    const corners = points(item.footprint);
    if (corners === undefined) return err("footprint lists corners as [x, y].");
    const footprint = toFootprint(corners);
    if (!footprint.ok) return err(footprint.problems.map((p) => p.message).join(" "));
    const roof = parseRoof(item);
    if (!roof.ok) return err(roof.error);
    const built = buildBuilding({
      objectid: text(item.objectid) || `epsq-${deps.newId()}`,
      footprint: footprint.footprint,
      baseHeight: Number(item.baseHeight),
      eavesHeight: roof.eavesHeight,
      lod: item.lod === 1 ? 1 : 2,
      roof: roof.roof,
    });
    if (!built.ok) return err(built.problems.map((p) => p.message).join(" "));
    return ok([
      {
        name: "create-feature",
        params: { feature: built.feature, generator: generatorOf(item) },
      },
    ]);
  },
};
