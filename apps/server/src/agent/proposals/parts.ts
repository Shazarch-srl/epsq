/**
 * Parts a model adds to a current building, as the editor's Add part tool adds them
 * (ADR-0020): the kernel builds the part and fits the building around it, so the contact is
 * classified and the shells stay valid (ADR-0006).
 */
import { collectBuildingParts, err, ok } from "@epsq/core";
import {
  type BuildingPartsSource,
  buildBuildingPart,
  extendBuilding,
  snapBuildingPartCorner,
  toFootprint,
} from "@epsq/geometry";
import { parseRoof } from "../reshaping.ts";
import { text } from "../tool.ts";
import { generatorOf, POINT_SCHEMA, type ProposalKind, points, ROOF_PROPERTIES } from "./kind.ts";

/** `parts`: each a new part of a current building, after those the draft already adds to it. */
export const PARTS: ProposalKind = {
  key: "parts",
  schema: {
    type: "array",
    description:
      "New parts of current buildings, each from a footprint touching the building or its " +
      "parts, heights and a roof. Read the building with explain first. Parts already added " +
      "in the draft stay; the next one joins them.",
    items: {
      type: "object",
      required: ["objectid", "footprint", "baseHeight", "eavesHeight", "roof"],
      properties: {
        objectid: { type: "string", description: "The current building that takes the part." },
        partObjectid: { type: "string" },
        footprint: {
          type: "array",
          description:
            "Outline corners [x, y] in the database CRS, not closed, sharing a stretch of wall " +
            "with the building; corners within 2 cm of its outline are put on it.",
          items: POINT_SCHEMA,
        },
        baseHeight: { type: "number", description: "Ground elevation of the part, metres." },
        ...ROOF_PROPERTIES,
        virtual: {
          type: "boolean",
          description:
            "Where the parts touch, they are one space divided virtually, not by a wall. Only " +
            "when the person states it; it holds for every part the draft adds to the building.",
        },
      },
    },
  },
  async propose(item, deps) {
    const objectid = text(item.objectid);
    const current = objectid === "" ? undefined : await deps.current(objectid);
    if (current === undefined) return err(`There is no current building ${objectid}.`);
    const source = await deps.store.buildingParts(current.id);
    if (!source.ok) return err(`${objectid}: ${source.problem}${remedyText(source)}`);
    const { snapshot } = source;

    const previous = collectBuildingParts(deps.drafted).get(objectid);
    const earlier = previous?.parts ?? [];
    const neighbours = [...snapshot.members.map((m) => m.feature), ...earlier];
    const corners = points(item.footprint);
    if (corners === undefined) return err("footprint lists corners as [x, y].");
    const footprint = toFootprint(corners.map((c) => snapBuildingPartCorner(c, neighbours)));
    if (!footprint.ok) return err(footprint.problems.map((p) => p.message).join(" "));
    const roof = parseRoof(item);
    if (!roof.ok) return err(roof.error);
    const part = buildBuildingPart({
      objectid: text(item.partObjectid) || `epsq-${deps.newId()}`,
      footprint: footprint.footprint,
      baseHeight: Number(item.baseHeight),
      eavesHeight: roof.eavesHeight,
      roof: roof.roof,
    });
    if (!part.ok) return err(part.problems.map((p) => p.message).join(" "));

    const parts = [...earlier, part.feature];
    const virtual = typeof item.virtual === "boolean" ? item.virtual : (previous?.virtual ?? false);
    const extended = extendBuilding(snapshot, parts, virtual);
    if (!extended.ok) return err(`${objectid}: ${extended.problem}`);
    return ok([
      {
        name: "add-building-parts",
        params: {
          feature: extended.feature,
          baseVersion: snapshot.version,
          parts,
          virtual,
          generator: generatorOf(item),
        },
      },
    ]);
  },
};

/** What would let the building take a part, when the refusal names it. */
function remedyText({ remedy }: Extract<BuildingPartsSource, { ok: false }>): string {
  return remedy?.kind === "classify-base"
    ? ` Its ground surface ${remedy.base} would need the ground class first (surfaceClasses); ` +
        "the part can be added once that is committed."
    : "";
}
