/**
 * `explain` (docs/architecture/llm-tools.md): a feature's properties, shape and history, in
 * registry terms.
 */
import type { Operation, PropertyValue, StoredTexture } from "@epsq/core";
import type { FacadeImage } from "@epsq/db";
import {
  openingWalls,
  readOpenings,
  type Shell3,
  textureMapOfPoints,
  toCentimetre,
  wallFacing,
  wallOutline,
} from "@epsq/geometry";
import { label } from "@epsq/schema";
import { shellInDraft } from "../draft-shell.ts";
import { themesInDraft } from "../draft-textures.ts";
import { openDraft } from "../drafting.ts";
import { shapeOf } from "../reshaping.ts";
import { fail, ok, problemText, type Tool, type ToolDeps, text } from "../tool.ts";

/** `explain`: a feature, its shape and its history, in registry terms. Read-only. */
export function explainTool(deps: ToolDeps): Tool {
  const { store, editing } = deps;
  return {
    name: "explain",
    title: "Explain a feature",
    description:
      "A feature's current properties, its shape when it is a part or a building (footprint " +
      "corners in the database CRS, the ground elevation and the eaves and ridge heights above " +
      "it), and its history (each version's change set intent, who committed it, from which " +
      "sources and, by property, where they state its values). " +
      "With walls, also the walls that take doors and windows: each wall's objectid, the way " +
      "it faces, its size, its corners in metres from its left end at the base seen from " +
      "outside, its openings, the images laid on it (straight ones can become textures) and the " +
      "themes it has a texture in; with changeSet too, openings and textures as that open " +
      "draft leaves them. For what a class is and may have, use schema. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        objectid: { type: "string", description: "A feature's objectid." },
        walls: {
          type: "boolean",
          description: "Also its walls, to place doors, windows and textures.",
        },
        changeSet: {
          type: "string",
          description:
            "With walls: an open draft's id, to read the openings and textures it has so far.",
        },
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
      const changeSet = text(args.changeSet);
      const draft = changeSet === "" ? undefined : await openDraft(editing, changeSet);
      if (draft?.ok === false) return fail(draft.error);
      const drafted = draft?.value.changeSet.operations ?? [];
      return ok({
        objectid,
        ...(detail === undefined
          ? { terminated: true }
          : {
              class: detail.className,
              label: label(detail.className),
              properties: detail.properties.map(compact),
              ...(shape === undefined ? {} : { shape }),
              ...(shell === undefined
                ? {}
                : {
                    walls: wallsOf(shell, objectid, {
                      drafted,
                      images: (await deps.facades?.facadeImages(undefined)) ?? [],
                      textures: await store.texturesOf(objectid),
                    }),
                  }),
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
                ...(Object.keys(v.changeSet.evidence).length === 0
                  ? {}
                  : { evidence: v.changeSet.evidence }),
              }),
        })),
      });
    },
  };
}

/**
 * The walls of a shell that take doors and windows, as the opening tool reads them, with the
 * openings and textures they have once the draft's operations are in, and the images laid on
 * them; a shell whose openings EPSq cannot edit says why instead.
 */
function wallsOf(
  stored: Shell3,
  objectid: string,
  on: {
    readonly drafted: readonly Operation[];
    readonly images: readonly FacadeImage[];
    readonly textures: readonly StoredTexture[];
  },
) {
  const { drafted } = on;
  const inDraft = shellInDraft(stored, objectid, drafted);
  if (!inDraft.ok) return { cannotEdit: inDraft.error };
  const shell = inDraft.value;
  const openings = readOpenings(shell);
  if (!openings.ok) return { cannotEdit: problemText(openings.problems) };
  return openingWalls(shell).map(({ objectid, frame, polygon }) => ({
    objectid,
    faces: wallFacing(frame.normal),
    width: toCentimetre(frame.width),
    height: toCentimetre(frame.height),
    corners: wallOutline(frame, polygon),
    openings: (openings.openings.get(objectid) ?? []).map(({ kind, ...at }) => ({
      objectid: at.objectid,
      kind,
      offset: toCentimetre(at.offset),
      sill: toCentimetre(at.sill),
      width: toCentimetre(at.width),
      height: toCentimetre(at.height),
    })),
    images: on.images
      .filter((i) => i.surface === objectid)
      .map((i) => ({ id: i.id, name: i.name, straight: textureMapOfPoints(i) !== undefined })),
    textures: themesInDraft(on.textures, objectid, drafted),
  }));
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
