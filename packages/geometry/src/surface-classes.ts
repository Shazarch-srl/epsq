/**
 * Give boundary surfaces of a building or building part another class (CityGML 3.0,
 * OGC 20-010 §8.2.1.11 boundary surfaces; Construction module thematic surfaces), for data
 * that classifies them wrongly, such as a shell whose surfaces are all walls.
 *
 * Identity (ADR-0017, point 2: the tool declares it): a feature keeps its class for its whole
 * life, so a surface given another class ends, and a new surface with a new objectid takes
 * its LoD 2 polygons, holes included. The other surfaces continue with their objectid, class
 * and polygons, and the solid, when the feature has one, is rewritten over the same polygons
 * (ADR-0012), so the shell is drawn and checked whole; textures stay, as their surfaces keep
 * their plane (ADR-0025, decision 6).
 */
import {
  CLASS_OF,
  CLOSURE_CLASS,
  INTERIOR_WALL_CLASS,
  OUTER_CEILING_CLASS,
  OUTER_FLOOR_CLASS,
} from "./building.ts";
import type { NewFeature } from "./feature-tree.ts";
import type { Shell3 } from "./openings.ts";

/** The classes offered: the boundary surfaces of a building's or part's outer shell. */
export const SURFACE_CLASSES: readonly string[] = [
  CLASS_OF.ground,
  CLASS_OF.wall,
  INTERIOR_WALL_CLASS,
  CLASS_OF.roof,
  OUTER_FLOOR_CLASS,
  OUTER_CEILING_CLASS,
  CLOSURE_CLASS,
];

const BOUNDARY = "core:boundary";
const LOD2_SURFACE = "core:lod2MultiSurface";
const LOD2_SOLID = "core:lod2Solid";

export interface SurfaceClassesInput {
  /** The building or building part whose boundary surfaces change. */
  readonly objectid: string;
  readonly className: string;
  readonly shell: Shell3;
  /** The new class of each surface that changes, by the surface's current objectid. */
  readonly classes: ReadonlyMap<string, string>;
  readonly newId: () => string;
}

export interface SurfaceClassProblem {
  readonly objectid: string;
  readonly message: string;
}

/**
 * The feature's new LoD 2 tree, in which each surface named in `classes` is replaced by a new
 * one of its new class and every other surface continues; or why it cannot be.
 */
export function classifySurfaces(
  input: SurfaceClassesInput,
):
  | { readonly ok: true; readonly feature: NewFeature }
  | { readonly ok: false; readonly problems: readonly SurfaceClassProblem[] } {
  const { shell, classes, newId } = input;
  const problems = [...classes].flatMap(([objectid, className]): SurfaceClassProblem[] => {
    const message = surfaceProblem(input, objectid, className);
    return message === undefined ? [] : [{ objectid, message }];
  });
  if (classes.size === 0) {
    problems.push({ objectid: input.objectid, message: "Choose a surface and its new class." });
  }
  if (problems.length > 0) return { ok: false, problems };
  const children = shell.surfaces.map(({ objectid, className, lod2 }) => {
    const changed = classes.get(objectid);
    const surface = changed === undefined ? objectid : newId();
    const polygons = lod2.map((polygon) => ({ ...polygon, objectid: newId() }));
    return {
      property: BOUNDARY,
      feature: {
        objectid: surface,
        className: changed ?? className,
        geometries:
          polygons.length === 0
            ? []
            : [
                {
                  property: LOD2_SURFACE,
                  lod: "2",
                  geometry: { type: "MultiSurface" as const, objectid: newId(), polygons },
                },
              ],
        children: [],
      },
    };
  });
  const polygons = children.flatMap((c) =>
    c.feature.geometries.flatMap((g) => g.geometry.polygons),
  );
  return {
    ok: true,
    feature: {
      objectid: input.objectid,
      className: input.className,
      geometries: shell.solid
        ? [
            {
              property: LOD2_SOLID,
              lod: "2",
              geometry: { type: "Solid", objectid: newId(), shellObjectid: newId(), polygons },
            },
          ]
        : [],
      children,
    },
  };
}

/** Why one surface cannot take the class, in words a person can act on. */
function surfaceProblem(input: SurfaceClassesInput, objectid: string, className: string) {
  const surface = input.shell.surfaces.find((s) => s.objectid === objectid);
  if (surface === undefined) return `It is not a boundary surface of ${input.objectid}.`;
  if (!SURFACE_CLASSES.includes(className)) {
    return `${className} is not a class this tool gives; it gives ${SURFACE_CLASSES.join(", ")}.`;
  }
  if (className === surface.className) return `It is already a ${className}.`;
  if (surface.lod2.length === 0) return "It has no LoD 2 geometry to carry.";
  if (surface.lod3.length > 0 || surface.fillings.length > 0) {
    return "It has an LoD 3 shell or openings, which a new surface would not carry.";
  }
  if (surface.recorded === true) {
    return "It has attributes, a texture or references, which a new surface would not carry.";
  }
  return undefined;
}
