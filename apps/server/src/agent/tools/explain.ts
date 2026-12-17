/**
 * `explain` (docs/architecture/llm-tools.md): a feature's properties, shape and history, in
 * registry terms.
 */
import type { PropertyValue } from "@epsq/core";
import { readOpenings, type Shell3, wallFacing, wallFrame, wallOutline } from "@epsq/geometry";
import { label } from "@epsq/schema";
import { shapeOf } from "../reshaping.ts";
import { fail, ok, type Tool, type ToolDeps, text } from "../tool.ts";

/** `explain`: a feature, its shape and its history, in registry terms. Read-only. */
export function explainTool(deps: ToolDeps): Tool {
  const { store, editing } = deps;
  return {
    name: "explain",
    title: "Explain a feature",
    description:
      "A feature's current properties, its shape when it is a part or a building (footprint " +
      "corners in the database CRS, the ground elevation and the eaves and ridge heights above " +
      "it), and its history (each version's change set intent, who committed it and from which sources). " +
      "With walls, also the walls that take doors and windows: each wall's objectid, the way " +
      "it faces, its size, its corners in metres from its left end at the base seen from " +
      "outside, and its openings. For what a class is and may have, use schema. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        objectid: { type: "string", description: "A feature's objectid." },
        walls: { type: "boolean", description: "Also its walls, to place doors and windows." },
      },
      required: ["objectid"],
      additionalProperties: false,
    },
    access: "read",
    async call(args) {
      const objectid = text(args.objectid);
      if (objectid === "") return fail("Give a feature's objectid. For a class, use schema.");
      if (editing === undefined) return fail("Feature history is not available on this server.");
      const history = await editing.history(objectid);
      if (!history.ok) return fail(`There is no feature ${objectid}.`);
      const current = history.value.find((v) => v.terminationDate === undefined);
      const detail = current === undefined ? undefined : await store.getFeature(current.id);
      // A part's or building's footprint, so a model can place a cut or tell what touches.
      const shape = current === undefined ? undefined : shapeOf(await store.surfaces(current.id));
      const shell =
        current !== undefined && args.walls === true ? await store.shell(current.id) : undefined;
      return ok({
        objectid,
        ...(detail === undefined
          ? { terminated: true }
          : {
              class: detail.className,
              label: label(detail.className),
              properties: detail.properties.map(compact),
              ...(shape === undefined ? {} : { shape }),
              ...(shell === undefined ? {} : { walls: wallsOf(shell) }),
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
    },
  };
}

/**
 * The walls of a shell that take doors and windows, as the opening tool reads them, with the
 * openings they have; a shell whose openings EPSq cannot edit says why instead.
 */
function wallsOf(shell: Shell3) {
  const openings = readOpenings(shell);
  if (!openings.ok) return { cannotEdit: openings.problems.map((p) => p.message).join(" ") };
  return shell.surfaces.flatMap((s) => {
    const framed = wallFrame(s);
    if (!framed.ok) return [];
    const { frame, polygon } = framed;
    return [
      {
        objectid: s.objectid,
        faces: wallFacing(frame.normal),
        width: round(frame.width),
        height: round(frame.height),
        corners: wallOutline(frame, polygon),
        openings: (openings.openings.get(s.objectid) ?? []).map(({ objectid, kind, ...at }) => ({
          objectid,
          kind,
          offset: round(at.offset),
          sill: round(at.sill),
          width: round(at.width),
          height: round(at.height),
        })),
      },
    ];
  });
}

const round = (m: number) => Math.round(m * 100) / 100;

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
