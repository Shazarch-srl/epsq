/**
 * Tools that place one object at a point (ADR-0006, ADR-0012): a tree, a piece of city
 * furniture or another object becomes a feature with one closed LoD 2 solid, valid by
 * construction (planar faces, outward, watertight). Geometry tools are where CityGML class and
 * property names are allowed (AGENTS.md).
 *
 * CityGML 3.0 (OGC 20-010): `veg:SolitaryVegetationObject` (§8.12.1.3) with its `veg:height`,
 * `veg:trunkDiameter` and `veg:crownDiameter`; `frn:CityFurniture` (§8.4.1.1) and
 * `gen:GenericOccupiedSpace` (§8.7.1.2); all are occupied spaces, so their shape is
 * `core:lod2Solid` (Core, AbstractSpace).
 */
import type { NewFeature } from "./feature-tree.ts";
import type { Vec2 } from "./footprint.ts";
import type { Vec3 } from "./planarity.ts";

/** The classes these tools make, for the editor to offer and name. */
export const TREE_CLASS = "veg:SolitaryVegetationObject";
export const OBJECT_CLASSES = ["frn:CityFurniture", "gen:GenericOccupiedSpace"] as const;
export type ObjectClass = (typeof OBJECT_CLASSES)[number];

/** Sides of the polygons that stand for round trunks, crowns and posts. */
const ROUND = 12;
/** Thinnest part a tool makes (m): below it faces get too small for a 1 mm tolerance. */
export const MIN_SIZE = 0.05;

export interface TreeInput {
  readonly objectid: string;
  /** Where the trunk meets the ground, in the database CRS. */
  readonly at: Vec3;
  /** From the ground to the top of the crown (m). */
  readonly height: number;
  readonly trunkDiameter: number;
  readonly crownDiameter: number;
  /** Round for broadleaf trees, conical for conifers. */
  readonly crown: "round" | "conical";
}

export type ObjectShape =
  | {
      readonly kind: "box";
      readonly width: number;
      readonly depth: number;
      readonly height: number;
      /** Degrees counter-clockwise from east, for the width. */
      readonly rotation: number;
    }
  | { readonly kind: "post"; readonly diameter: number; readonly height: number };

export interface ObjectInput {
  readonly objectid: string;
  readonly className: ObjectClass;
  readonly at: Vec3;
  readonly shape: ObjectShape;
}

/** A typical tree to start from; the person adjusts its sizes (m). */
export interface TreePreset {
  readonly name: string;
  /** An icon name of the editor's set. */
  readonly icon: string;
  readonly tree: Omit<TreeInput, "objectid" | "at">;
}

/** A typical object to start from; the person adjusts its sizes (m). */
export interface ObjectPreset {
  readonly name: string;
  readonly icon: string;
  readonly shape: ObjectShape;
}

const tree = (height: number, trunk: number, crown: number, form: TreeInput["crown"]) => ({
  height,
  trunkDiameter: trunk,
  crownDiameter: crown,
  crown: form,
});
const box = (width: number, depth: number, height: number): ObjectShape => ({
  kind: "box",
  width,
  depth,
  height,
  rotation: 0,
});
const post = (diameter: number, height: number): ObjectShape => ({
  kind: "post",
  diameter,
  height,
});

export const TREE_PRESETS: readonly TreePreset[] = [
  { name: "Broadleaf tree", icon: "tree", tree: tree(12, 0.5, 8, "round") },
  { name: "Conifer", icon: "conifer", tree: tree(15, 0.4, 5, "conical") },
  { name: "Young tree", icon: "tree", tree: tree(5, 0.15, 2.5, "round") },
  { name: "Shrub", icon: "plant-cover", tree: tree(1.5, 0.1, 1.5, "round") },
];

/** Typical sizes per class, from common street furniture dimensions. */
export const OBJECT_PRESETS: Readonly<Record<ObjectClass, readonly ObjectPreset[]>> = {
  "frn:CityFurniture": [
    { name: "Bench", icon: "furniture", shape: box(1.8, 0.6, 0.45) },
    { name: "Bin", icon: "bin", shape: post(0.5, 1) },
    { name: "Bollard", icon: "bollard", shape: post(0.2, 0.9) },
    { name: "Lamp post", icon: "lamp", shape: post(0.2, 6) },
    { name: "Sign", icon: "sign", shape: post(0.1, 2.5) },
    { name: "Shelter", icon: "bus-stop", shape: box(4, 1.5, 2.6) },
    { name: "Kiosk", icon: "kiosk", shape: box(3, 2, 2.8) },
    { name: "Fountain", icon: "fountain", shape: post(3, 0.8) },
  ],
  "gen:GenericOccupiedSpace": [
    { name: "Block", icon: "box", shape: box(2, 2, 2) },
    { name: "Column", icon: "post", shape: post(0.6, 3) },
  ],
};

export type Built =
  | { readonly ok: true; readonly feature: NewFeature }
  | { readonly ok: false; readonly problems: readonly string[] };

/** A tree: a trunk and a crown as one solid of revolution. */
export function buildTree(input: TreeInput): Built {
  const { height, trunkDiameter, crownDiameter } = input;
  const problems = [
    ...sizeProblems({ height, "trunk diameter": trunkDiameter, "crown diameter": crownDiameter }),
    ...(crownDiameter <= trunkDiameter
      ? ["The crown must be wider than the trunk."]
      : height < 1
        ? ["A tree needs a height of at least 1 m."]
        : []),
  ];
  if (problems.length > 0) return { ok: false, problems };
  const r = trunkDiameter / 2;
  const R = crownDiameter / 2;
  // Where the crown starts, as a share of the height: low for conifers, which branch low.
  const base = height * (input.crown === "conical" ? 0.2 : 0.35);
  const span = height - base;
  // The profile from the foot of the trunk to the top, as (radius, height) pairs.
  const profile: Vec2[] =
    input.crown === "conical"
      ? [
          [r, 0],
          [r, base],
          [R, base],
          [0, height],
        ]
      : [
          [r, 0],
          [r, base],
          [R * 0.65, base],
          [R, base + span * 0.35],
          [R * 0.85, base + span * 0.75],
          [R * 0.4, height - span * 0.04],
          [0, height],
        ];
  return {
    ok: true,
    feature: solidFeature(input.objectid, TREE_CLASS, revolve(input.at, profile)),
  };
}

/** City furniture or another object: a box or a post standing at a point. */
export function buildObject(input: ObjectInput): Built {
  const { shape } = input;
  const problems =
    shape.kind === "box"
      ? sizeProblems({ width: shape.width, depth: shape.depth, height: shape.height })
      : sizeProblems({ diameter: shape.diameter, height: shape.height });
  if (!Number.isFinite(shape.kind === "box" ? shape.rotation : 0)) {
    problems.push("Enter the rotation in degrees.");
  }
  if (problems.length > 0) return { ok: false, problems };
  const rings =
    shape.kind === "box"
      ? prism(input.at, rectangle(shape.width, shape.depth, shape.rotation), shape.height)
      : revolve(input.at, [
          [shape.diameter / 2, 0],
          [shape.diameter / 2, shape.height],
        ]);
  return { ok: true, feature: solidFeature(input.objectid, input.className, rings) };
}

/**
 * The attributes a tree takes from its shape, as property values: lengths are `core:Measure`
 * in metres (OGC 20-010 §8.12.1.3).
 */
export function treeAttributes(
  input: TreeInput,
): readonly (readonly [string, { type: string; value: number; qualifiers: { uom: string } }])[] {
  const metres = (value: number) => ({ type: "core:Measure", value, qualifiers: { uom: "m" } });
  return [
    ["veg:height", metres(input.height)],
    ["veg:trunkDiameter", metres(input.trunkDiameter)],
    ["veg:crownDiameter", metres(input.crownDiameter)],
  ];
}

function sizeProblems(sizes: Readonly<Record<string, number>>): string[] {
  return Object.entries(sizes).flatMap(([name, value]) =>
    Number.isFinite(value) && value >= MIN_SIZE
      ? []
      : [`The ${name} must be at least ${MIN_SIZE} m.`],
  );
}

/** Corners of a width × depth rectangle around the origin, counter-clockwise from above. */
function rectangle(width: number, depth: number, rotation: number): Vec2[] {
  const a = (rotation * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [
    [-width / 2, -depth / 2],
    [width / 2, -depth / 2],
    [width / 2, depth / 2],
    [-width / 2, depth / 2],
  ].map(
    ([x, y]): Vec2 => [
      (x as number) * c - (y as number) * s,
      (x as number) * s + (y as number) * c,
    ],
  );
}

/** A vertical prism over a counter-clockwise outline: bottom, sides, top; outward. */
function prism(at: Vec3, outline: readonly Vec2[], height: number): Vec3[][] {
  const point = (p: Vec2, z: number): Vec3 => [at[0] + p[0], at[1] + p[1], at[2] + z];
  return [
    [...outline].reverse().map((p) => point(p, 0)),
    ...outline.map((a, i) => {
      const b = outline[(i + 1) % outline.length] as Vec2;
      return [point(a, 0), point(b, 0), point(b, height), point(a, height)];
    }),
    outline.map((p) => point(p, height)),
  ];
}

/**
 * A solid of revolution around the vertical through `at`: a regular polygon for each profile
 * point, joined by trapezoids (planar by symmetry), closed by the bottom polygon and, where
 * the profile ends on the axis, by triangles to the apex. Faces point outward.
 */
function revolve(at: Vec3, profile: readonly Vec2[]): Vec3[][] {
  const angle = (i: number) => (2 * Math.PI * i) / ROUND;
  const point = ([radius, z]: Vec2, i: number): Vec3 => [
    at[0] + radius * Math.cos(angle(i)),
    at[1] + radius * Math.sin(angle(i)),
    at[2] + z,
  ];
  const sides = [...Array(ROUND).keys()];
  const [first] = profile;
  if (first === undefined) return [];
  const faces: Vec3[][] = [sides.map((i) => point(first, ROUND - i))];
  profile.slice(1).forEach((next, k) => {
    const prev = profile[k] as Vec2;
    for (const i of sides) {
      const face =
        next[0] === 0
          ? [point(prev, i), point(prev, i + 1), point(next, 0)]
          : [point(prev, i), point(prev, i + 1), point(next, i + 1), point(next, i)];
      faces.push(face);
    }
  });
  const last = profile.at(-1) as Vec2;
  if (last[0] > 0) faces.push(sides.map((i) => point(last, i)));
  return faces;
}

function solidFeature(objectid: string, className: string, rings: readonly Vec3[][]): NewFeature {
  return {
    objectid,
    className,
    geometries: [
      {
        property: "core:lod2Solid",
        lod: "2",
        geometry: {
          type: "Solid",
          objectid: `${objectid}-lod2-solid`,
          shellObjectid: `${objectid}-lod2-shell`,
          polygons: rings.map((ring, i) => ({
            objectid: `${objectid}-lod2-poly-${i + 1}`,
            exterior: [...ring, ring[0] as Vec3],
          })),
        },
      },
    ],
    children: [],
  };
}
