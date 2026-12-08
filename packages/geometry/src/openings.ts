/**
 * Openings in walls (R8, ADR-0024): windows and doors as filling surfaces of a wall, in an
 * LoD 3 shell copied from the feature's LoD 2 shell. The LoD 2 shell stays as surveyed; the
 * LoD 3 one has, for each opening, a hole in its wall (or a notch where the opening stands on
 * the wall's base) sealed by a `con:WindowSurface` or `con:DoorSurface` under the wall's
 * `con:fillingSurface`, so the LoD 3 solid stays closed.
 *
 * CityGML 3.0 (OGC 20-010): §8.2.1.11 boundary surfaces; Construction module,
 * AbstractConstructionSurface.fillingSurface, WindowSurface, DoorSurface. citydb-tool reads
 * CityGML 2.0's `bldg:opening` the same way.
 */
import type { NewFeature, NewPolygon } from "./feature-tree.ts";
import { MIN_EDGE, type Vec2 } from "./footprint.ts";
import { newellNormal, openRing, type Polygon, type Vec3 } from "./planarity.ts";

export const OPENING_CLASS = { window: "con:WindowSurface", door: "con:DoorSurface" } as const;
export type OpeningKind = keyof typeof OPENING_CLASS;
export const FILLING_PROPERTY = "con:fillingSurface";
export const WALL_CLASS = "con:WallSurface";
const BOUNDARY = "core:boundary";
const LOD3_SOLID = "core:lod3Solid";
const LOD3_SURFACE = "core:lod3MultiSurface";

/** A boundary surface as the opening tool reads it, with its openings. */
export interface ShellSurface3 {
  readonly objectid: string;
  readonly className: string;
  readonly lod2: readonly Polygon[];
  /** Empty while the feature has no LoD 3 shell. */
  readonly lod3: readonly Polygon[];
  /** Its filling surfaces, each with its LoD 3 polygons. */
  readonly fillings: readonly {
    readonly objectid: string;
    readonly className: string;
    readonly polygons: readonly Polygon[];
  }[];
}

/** A building or building part's shell as the opening tool reads it. */
export interface Shell3 {
  /** The feature has an LoD 2 solid, so its LoD 3 shell gets one too. */
  readonly solid: boolean;
  readonly surfaces: readonly ShellSurface3[];
}

/**
 * A rectangular opening in its wall's plane, seen from outside: `offset` from the wall's left
 * end to the opening's left side, `sill` from the wall's lowest point to the opening's bottom
 * (0: it stands on the wall's base), in metres.
 */
export interface Opening {
  readonly objectid: string;
  readonly kind: OpeningKind;
  readonly offset: number;
  readonly sill: number;
  readonly width: number;
  readonly height: number;
}

export type OpeningProblem = {
  readonly code:
    | "wall"
    | "lod3"
    | "not-rectangle"
    | "size"
    | "outside"
    | "base"
    | "overlap"
    | "other-wall";
  readonly message: string;
  readonly objectid?: string;
};

type Problems = { readonly ok: false; readonly problems: OpeningProblem[] };

/**
 * A wall's plane: `x` along it to the right seen from outside, `y` up it, `normal` outwards
 * (the side its exterior ring turns anticlockwise to). Coordinates are relative to `origin`,
 * the wall's left end at its lowest point, to keep precision with large CRS coordinates.
 */
export interface WallFrame {
  readonly origin: Vec3;
  readonly x: Vec3;
  readonly y: Vec3;
  readonly normal: Vec3;
  /** The wall's length and height in its plane (m). */
  readonly width: number;
  readonly height: number;
}

/** Walls tilted further than this from the vertical take no openings (sin 2°). */
const VERTICAL = Math.sin((2 * Math.PI) / 180);
/** How far (m) a stored corner may be from where the frame puts it. */
const SAME = 0.001;

/** The frame of a wall made of one polygon, or why it takes no openings. */
export function wallFrame(
  surface: Pick<ShellSurface3, "objectid" | "className" | "lod2">,
): { readonly ok: true; readonly frame: WallFrame; readonly polygon: Polygon } | Problems {
  const wall = (message: string): Problems => ({
    ok: false,
    problems: [{ code: "wall", message, objectid: surface.objectid }],
  });
  const [polygon, ...more] = surface.lod2;
  if (surface.className !== WALL_CLASS) return wall("Openings go in wall surfaces.");
  if (polygon === undefined || more.length > 0) {
    return wall("Openings go in walls made of one polygon.");
  }
  const ring = openRing(polygon.exterior);
  const n = newellNormal(ring);
  const size = Math.hypot(...n);
  if (size === 0) return wall("This wall has no area.");
  const normal = scale(n, 1 / size);
  if (Math.abs(normal[2]) > VERTICAL) return wall("Openings go in vertical walls.");
  const x = unit([-normal[1], normal[0], 0]);
  const y = cross(normal, x);
  const [first] = ring as [Vec3];
  const local = ring.map((p) => [dot(sub(p, first), x), dot(sub(p, first), y)] as const);
  const depth = ring.reduce((s, p) => s + dot(sub(p, first), normal), 0) / ring.length;
  const [minX, minY] = [Math.min(...local.map((p) => p[0])), Math.min(...local.map((p) => p[1]))];
  const origin = add(first, add(scale(x, minX), add(scale(y, minY), scale(normal, depth))));
  return {
    ok: true,
    polygon,
    frame: {
      origin,
      x,
      y,
      normal,
      width: Math.max(...local.map((p) => p[0])) - minX,
      height: Math.max(...local.map((p) => p[1])) - minY,
    },
  };
}

/** A point of the wall's plane in the database CRS. */
export const onWall = (frame: WallFrame, [u, v]: Vec2): Vec3 =>
  add(frame.origin, add(scale(frame.x, u), scale(frame.y, v)));

/** A point's place in the wall's plane, and its distance in front of it. */
export function inWall(frame: WallFrame, p: Vec3): { readonly at: Vec2; readonly depth: number } {
  const d = sub(p, frame.origin);
  return { at: [dot(d, frame.x), dot(d, frame.y)], depth: dot(d, frame.normal) };
}

/** The opening's corners in its wall's plane, anticlockwise from the bottom left. */
export function openingCorners(o: Pick<Opening, "offset" | "sill" | "width" | "height">): Vec2[] {
  const [x0, y0, x1, y1] = [o.offset, o.sill, o.offset + o.width, o.sill + o.height];
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

/**
 * The openings of each wall, read from the LoD 3 shell; empty when there is none. Refused
 * when the LoD 3 shell is not the LoD 2 one with openings (made elsewhere, in more detail) or
 * an opening is not a rectangle in its wall: the tool would lose that detail.
 */
export function readOpenings(
  shell: Shell3,
): { readonly ok: true; readonly openings: ReadonlyMap<string, Opening[]> } | Problems {
  const lod3 = (message: string, objectid?: string): Problems => ({
    ok: false,
    problems: [{ code: "lod3", message, ...(objectid === undefined ? {} : { objectid }) }],
  });
  const openings = new Map<string, Opening[]>();
  if (shell.surfaces.every((s) => s.lod3.length === 0 && s.fillings.length === 0)) {
    return { ok: true, openings };
  }
  for (const s of shell.surfaces) {
    if (s.lod3.length !== s.lod2.length) {
      return lod3(
        "Its LoD 3 shell has more detail than LoD 2: edit it where it was made.",
        s.objectid,
      );
    }
    if (s.fillings.length === 0) continue;
    const framed = wallFrame(s);
    if (!framed.ok) return lod3("It has openings in a surface EPSq cannot edit.", s.objectid);
    const list: Opening[] = [];
    for (const f of s.fillings) {
      const kind = kindOf(f.className);
      const rectangle =
        f.polygons.length === 1 ? rectangleOf(framed.frame, f.polygons[0]) : undefined;
      if (kind === undefined || rectangle === undefined) {
        return {
          ok: false,
          problems: [
            {
              code: "not-rectangle",
              message: "It has an opening that is not a rectangle in its wall.",
              objectid: f.objectid,
            },
          ],
        };
      }
      list.push({ objectid: f.objectid, kind, ...rectangle });
    }
    openings.set(s.objectid, list);
  }
  return { ok: true, openings };
}

/**
 * An opening as it stands, for a tool that rebuilds the feature's shape: its wall now and its
 * corners in the database CRS, so it can be found again in the new shape.
 */
export interface StandingOpening {
  readonly objectid: string;
  readonly kind: OpeningKind;
  readonly wall: string;
  readonly corners: readonly Vec3[];
}

/** The openings of a feature's stored shell, as they stand; refused as `readOpenings` refuses. */
export function standingOpenings(
  shell: Shell3,
): { readonly ok: true; readonly openings: StandingOpening[] } | Problems {
  const read = readOpenings(shell);
  if (!read.ok) return read;
  const openings: StandingOpening[] = [];
  for (const s of shell.surfaces) {
    const list = read.openings.get(s.objectid) ?? [];
    const framed = list.length === 0 ? undefined : wallFrame(s);
    if (framed?.ok !== true) continue;
    for (const o of list) {
      const corners = openingCorners(o).map((p) => onWall(framed.frame, p));
      openings.push({ objectid: o.objectid, kind: o.kind, wall: s.objectid, corners });
    }
  }
  return { ok: true, openings };
}

/**
 * The openings a pending reshape gives a feature, as they stand; undefined when it leaves the
 * LoD 3 shell as it is (a reshape of another tool), so the stored openings still stand.
 */
export function openingsOfTree(tree: NewFeature): StandingOpening[] | undefined {
  const decides = tree.children.some(
    ({ feature }) =>
      feature.geometries.some((g) => g.lod === "3") || feature.emptied?.includes(LOD3_SURFACE),
  );
  if (!decides) return undefined;
  return tree.children.flatMap(({ feature: wall }) =>
    wall.children.flatMap(({ property, feature }) => {
      const kind = kindOf(feature.className);
      const polygon = feature.geometries[0]?.geometry.polygons[0];
      if (property !== FILLING_PROPERTY || kind === undefined || polygon === undefined) return [];
      const corners = openRing(polygon.exterior);
      return [{ objectid: feature.objectid, kind, wall: wall.objectid, corners }];
    }),
  );
}

const kindOf = (className: string) =>
  (Object.keys(OPENING_CLASS) as OpeningKind[]).find((k) => OPENING_CLASS[k] === className);

/** A feature's new tree from a tool that rebuilds LoD 2, and whether it has an LoD 3 shell now. */
export interface RebuiltTree {
  readonly feature: NewFeature;
  readonly lod3: boolean;
}

/**
 * The rebuilt trees with the openings carried into them (ADR-0024). Each opening goes in the
 * wall of the new shape whose plane holds it and whose stretch covers it, measured again from
 * that wall's left end. In its own wall it keeps its objectid; in another (on a piece cut off,
 * or on the outline a merged neighbour brought) it is a new opening, as that wall is new. A
 * tree that had an LoD 3 shell and is left without openings ends it. Refused when an opening
 * finds no wall or no longer fits in it.
 */
export function carryOpenings(
  trees: readonly RebuiltTree[],
  openings: readonly StandingOpening[],
  newId: () => string,
): { readonly ok: true; readonly features: NewFeature[] } | Problems {
  if (openings.length === 0 && trees.every((t) => !t.lod3)) {
    return { ok: true, features: trees.map((t) => t.feature) };
  }
  const shells = trees.map((t) => shellOf(t.feature, openings));
  const walls = shells.flatMap((shell, tree) =>
    shell.surfaces.flatMap((s) => {
      const framed = s.className === WALL_CLASS ? wallFrame(s) : undefined;
      return framed?.ok === true ? [{ tree, wall: s.objectid, frame: framed.frame }] : [];
    }),
  );
  const placed = trees.map(() => new Map<string, Opening[]>());
  const problems: OpeningProblem[] = [];
  for (const o of openings) {
    const host = walls
      .map((w) => ({ ...w, at: o.corners.map((p) => inWall(w.frame, p)) }))
      .find((w) =>
        w.at.every(
          ({ at: [u, v], depth }) =>
            Math.abs(depth) <= 10 * SAME && u >= -SAME && u <= w.frame.width + SAME && v >= -SAME,
        ),
      );
    const byWall = host === undefined ? undefined : placed[host.tree];
    if (host === undefined || byWall === undefined) {
      const message = `A ${o.kind} would have no wall in the new shape: move or remove it first.`;
      problems.push({ code: "wall", message, objectid: o.objectid });
      continue;
    }
    const [us, vs] = [host.at.map((p) => p.at[0]), host.at.map((p) => p.at[1])];
    const [offset, sill] = [Math.min(...us), Math.min(...vs)];
    byWall.set(host.wall, [
      ...(byWall.get(host.wall) ?? []),
      {
        objectid: host.wall === o.wall ? o.objectid : newId(),
        kind: o.kind,
        offset,
        sill: sill <= SAME ? 0 : sill,
        width: Math.max(...us) - offset,
        height: Math.max(...vs) - sill,
      },
    ]);
  }
  if (problems.length > 0) return { ok: false, problems };
  const features: NewFeature[] = [];
  for (const [i, { feature, lod3 }] of trees.entries()) {
    const byWall = placed[i] ?? new Map<string, Opening[]>();
    const shell = shells[i];
    if (shell === undefined || (!lod3 && byWall.size === 0)) {
      features.push(feature);
      continue;
    }
    const { objectid, className } = feature;
    const shaped = shapeOpenings({ objectid, className, shell, openings: byWall, newId });
    if (shaped.ok) features.push(joinTrees(feature, shaped.feature));
    else {
      const kinds = new Map([...byWall.values()].flat().map((o) => [o.objectid, o.kind]));
      const fits = (p: OpeningProblem) =>
        `A ${kinds.get(p.objectid ?? "") ?? "opening"} no longer fits in its wall: move or remove it first.`;
      problems.push(
        ...shaped.problems.map((p) => (p.code === "outside" ? { ...p, message: fits(p) } : p)),
      );
    }
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, features };
}

/** A rebuilt tree read as the opening tool reads a shell; walls kept list their openings now. */
function shellOf(feature: NewFeature, openings: readonly StandingOpening[]): Shell3 {
  return {
    solid: feature.geometries.some((g) => g.geometry.type === "Solid"),
    surfaces: feature.children.map(({ feature: s }) => ({
      objectid: s.objectid,
      className: s.className,
      lod2: s.geometries.flatMap((g) => g.geometry.polygons),
      lod3: [],
      fillings: openings
        .filter((o) => o.wall === s.objectid)
        .map((o) => ({ objectid: o.objectid, className: OPENING_CLASS[o.kind], polygons: [] })),
    })),
  };
}

/** One tree naming what both name: geometries, contained features and emptied properties. */
function joinTrees(a: NewFeature, b: NewFeature): NewFeature {
  const emptied = [...new Set([...(a.emptied ?? []), ...(b.emptied ?? [])])];
  const inA = new Set(a.children.map((c) => c.feature.objectid));
  return {
    ...a,
    geometries: [...a.geometries, ...b.geometries],
    children: [
      ...a.children.map((c) => {
        const other = b.children.find((d) => d.feature.objectid === c.feature.objectid);
        return other === undefined ? c : { ...c, feature: joinTrees(c.feature, other.feature) };
      }),
      ...b.children.filter((d) => !inA.has(d.feature.objectid)),
    ],
    ...(emptied.length === 0 ? {} : { emptied }),
  };
}

/** The rectangle a polygon is in the wall's plane, or undefined. */
function rectangleOf(frame: WallFrame, polygon: Polygon | undefined) {
  if (polygon === undefined || (polygon.interiors?.length ?? 0) > 0) return undefined;
  const ring = openRing(polygon.exterior).map((p) => inWall(frame, p));
  if (ring.length !== 4 || ring.some((p) => Math.abs(p.depth) > 10 * SAME)) return undefined;
  const xs = ring.map((p) => p.at[0]);
  const ys = ring.map((p) => p.at[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const corners: Vec2[] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const found = corners.every((c) =>
    ring.some((p) => Math.abs(p.at[0] - c[0]) <= SAME && Math.abs(p.at[1] - c[1]) <= SAME),
  );
  return found
    ? { offset: x0, sill: Math.abs(y0) <= SAME ? 0 : y0, width: x1 - x0, height: y1 - y0 }
    : undefined;
}

export interface OpeningsInput {
  readonly objectid: string;
  readonly className: string;
  readonly shell: Shell3;
  /** Every opening the feature will have, by wall objectid. */
  readonly openings: ReadonlyMap<string, readonly Opening[]>;
  /** A fresh id for each geometry and polygon: ids are new in every version. */
  readonly newId: () => string;
}

/**
 * The feature's new tree: its LoD 3 shell, the LoD 2 shell copied with the openings cut into
 * their walls and sealed by their filling surfaces, and the LoD 3 solid when it has an LoD 2
 * one. Only LoD 3 properties are named, so the reshape keeps LoD 2 as it is; openings left out
 * end, a wall's last one through `emptied`.
 */
export function shapeOpenings(
  input: OpeningsInput,
): { readonly ok: true; readonly feature: NewFeature } | Problems {
  const { shell, openings, newId } = input;
  if ([...openings.values()].every((list) => list.length === 0)) return withoutLod3(input);
  const problems: OpeningProblem[] = [];
  const walls = new Set(shell.surfaces.map((s) => s.objectid));
  const hostOf = new Map(
    shell.surfaces.flatMap((s) => s.fillings.map((f) => [f.objectid, s.objectid] as const)),
  );
  const seen = new Set<string>();
  for (const [wall, list] of openings) {
    if (!walls.has(wall)) {
      problems.push({
        code: "wall",
        message: "This wall is not part of the feature.",
        objectid: wall,
      });
    }
    for (const o of list) {
      // An opening keeps its objectid only in its own wall: moving it to another is a new one.
      const host = hostOf.get(o.objectid);
      if (seen.has(o.objectid) || (host !== undefined && host !== wall)) {
        const message = "An opening stays in its wall; add a new one to the other wall.";
        problems.push({ code: "other-wall", message, objectid: o.objectid });
      }
      seen.add(o.objectid);
    }
  }
  const cuts = new Map(
    shell.surfaces.flatMap((s) => {
      const own = openings.get(s.objectid) ?? [];
      if (own.length === 0) return [];
      const cut = cutOpenings(s, own);
      if (!cut.ok) problems.push(...cut.problems);
      return cut.ok ? [[s.objectid, { own, ...cut }] as const] : [];
    }),
  );
  const base = [...cuts.values()].flatMap((c) => c.base);
  const lod3 = (p: Omit<NewPolygon, "objectid">): NewPolygon => ({
    objectid: newId(),
    exterior: base.length === 0 ? p.exterior : withPoints(p.exterior, base),
    ...(p.interiors === undefined || p.interiors.length === 0 ? {} : { interiors: p.interiors }),
  });
  const solid: NewPolygon[] = [];
  const children = shell.surfaces.map((s): NewFeature["children"][number] => {
    const cut = cuts.get(s.objectid);
    const polygons = cut === undefined ? s.lod2.map(lod3) : [lod3(cut.wall)];
    const fillings = (cut?.own ?? []).map((o, i) => {
      const polygon: NewPolygon = { exterior: cut?.fillings[i] as Vec3[], objectid: newId() };
      solid.push(polygon);
      const feature = lod3Feature(o.objectid, OPENING_CLASS[o.kind], [polygon], newId);
      return { property: FILLING_PROPERTY, feature };
    });
    solid.push(...polygons);
    const emptied = fillings.length === 0 && s.fillings.length > 0 ? [FILLING_PROPERTY] : [];
    return {
      property: BOUNDARY,
      feature: {
        ...lod3Feature(s.objectid, s.className, polygons, newId),
        children: fillings,
        ...(emptied.length === 0 ? {} : { emptied }),
      },
    };
  });
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    feature: {
      objectid: input.objectid,
      className: input.className,
      geometries: shell.solid
        ? [
            {
              property: LOD3_SOLID,
              lod: "3",
              geometry: {
                type: "Solid",
                objectid: newId(),
                shellObjectid: newId(),
                polygons: solid,
              },
            },
          ]
        : [],
      children,
    },
  };
}

/**
 * The tree that ends a feature's LoD 3 shell and openings: LoD 3 exists to hold openings, so
 * without them the feature goes back to its LoD 2 shell alone.
 */
function withoutLod3({ objectid, className, shell }: OpeningsInput): {
  readonly ok: true;
  readonly feature: NewFeature;
} {
  return {
    ok: true,
    feature: {
      objectid,
      className,
      geometries: [],
      children: shell.surfaces.map((s) => ({
        property: BOUNDARY,
        feature: {
          objectid: s.objectid,
          className: s.className,
          geometries: [],
          children: [],
          emptied: [LOD3_SURFACE, ...(s.fillings.length > 0 ? [FILLING_PROPERTY] : [])],
        },
      })),
      ...(shell.solid ? { emptied: [LOD3_SOLID] } : {}),
    },
  };
}

function lod3Feature(
  objectid: string,
  className: string,
  polygons: readonly NewPolygon[],
  newId: () => string,
): NewFeature {
  return {
    objectid,
    className,
    geometries:
      polygons.length === 0
        ? []
        : [
            {
              property: LOD3_SURFACE,
              lod: "3",
              geometry: { type: "MultiSurface", objectid: newId(), polygons },
            },
          ],
    children: [],
  };
}

/**
 * The wall's polygon with its openings cut, and each opening's ring, or why they do not fit:
 * each keeps 1 cm from the wall's outline, its holes and the other openings, except an opening
 * standing on the wall's base, which becomes a notch in a level stretch of it.
 */
function cutOpenings(
  surface: ShellSurface3,
  openings: readonly Opening[],
):
  | {
      readonly ok: true;
      readonly wall: Omit<NewPolygon, "objectid">;
      readonly fillings: Vec3[][];
      /** The base corners of notches, which the surfaces sharing the base edge take too. */
      readonly base: Vec3[];
    }
  | Problems {
  const framed = wallFrame(surface);
  if (!framed.ok) return framed;
  const { frame, polygon } = framed;
  const problems: OpeningProblem[] = [];
  const problem = (o: Opening, code: OpeningProblem["code"], message: string) =>
    problems.push({ code, message, objectid: o.objectid });
  const flat = (ring: readonly Vec3[]) => openRing(ring).map((p) => inWall(frame, p).at);
  const exterior = flat(polygon.exterior);
  const holes = (polygon.interiors ?? []).map(flat);
  const notches = new Map<number, Opening[]>();

  for (const [i, o] of openings.entries()) {
    const corners = openingCorners(o);
    if (!(o.width >= MIN_EDGE && o.height >= MIN_EDGE)) {
      problem(o, "size", "An opening is at least 1 cm wide and high.");
      continue;
    }
    if (o.sill !== 0 && !(o.sill >= MIN_EDGE)) {
      problem(o, "base", "An opening stands on the wall's base or keeps 1 cm above it.");
      continue;
    }
    let skip = -1;
    if (o.sill === 0) {
      skip = exterior.findIndex((a, j) => {
        const b = exterior[(j + 1) % exterior.length] as Vec2;
        return (
          Math.abs(a[1]) <= SAME &&
          Math.abs(b[1]) <= SAME &&
          a[0] <= o.offset - MIN_EDGE &&
          b[0] >= o.offset + o.width + MIN_EDGE
        );
      });
      if (skip < 0) {
        problem(
          o,
          "base",
          "A door stands on a level stretch of the wall's base, 1 cm from its ends.",
        );
        continue;
      }
      notches.set(skip, [...(notches.get(skip) ?? []), o]);
    }
    const sides = edges(corners).filter((_, k) => !(skip >= 0 && k === 0));
    const outline = edges(exterior).filter((_, k) => k !== skip);
    const inside = corners.slice(skip >= 0 ? 2 : 0).every((c) => contains(exterior, c));
    if (!inside || tooClose(sides, outline)) {
      problem(o, "outside", "The opening keeps 1 cm inside the wall's outline.");
      continue;
    }
    if (
      holes.some(
        (h) =>
          tooClose(sides, edges(h)) ||
          h.some((p) => contains(corners, p)) ||
          corners.some((c) => contains(h, c)),
      )
    ) {
      problem(o, "overlap", "The opening keeps 1 cm from the wall's holes.");
      continue;
    }
    const other = openings.slice(0, i).find((p) => !apart(o, p));
    if (other !== undefined) {
      problem(o, "overlap", "Two openings overlap, or stand less than 1 cm apart.");
    }
  }
  if (problems.length > 0) return { ok: false, problems };

  const to3 = (p: Vec2) => onWall(frame, p);
  const outer = openRing(polygon.exterior);
  // A notch's base corners lie on the stored base edge itself, so the surface below the wall
  // (the ground) can take the same points and the shell stays closed.
  const base = new Map<string, [Vec3, Vec3]>();
  for (const [j, cuts] of notches) {
    const [a, b] = [outer[j] as Vec3, outer[(j + 1) % outer.length] as Vec3];
    const [ua, ub] = [exterior[j] as Vec2, exterior[(j + 1) % exterior.length] as Vec2];
    const at = (u: number) => lerp(a, b, (u - ua[0]) / (ub[0] - ua[0]));
    for (const o of cuts) base.set(o.objectid, [at(o.offset), at(o.offset + o.width)]);
  }
  const corners3 = (o: Opening): Vec3[] => {
    const [p0, p1, p2, p3] = openingCorners(o).map(to3) as [Vec3, Vec3, Vec3, Vec3];
    const [b0, b1] = base.get(o.objectid) ?? [p0, p1];
    return [b0, b1, p2, p3];
  };
  const ring: Vec3[] = [];
  for (const [j, p] of outer.entries()) {
    ring.push(p);
    const cuts = [...(notches.get(j) ?? [])].sort((a, b) => a.offset - b.offset);
    for (const o of cuts) {
      const [b0, b1, top1, top0] = corners3(o) as [Vec3, Vec3, Vec3, Vec3];
      ring.push(b0, top0, top1, b1);
    }
  }
  const closed = (r: readonly Vec3[]) => [...r, r[0] as Vec3];
  const windows = openings.filter((o) => o.sill > 0);
  return {
    ok: true,
    wall: {
      exterior: closed(ring),
      interiors: [
        ...(polygon.interiors ?? []),
        // Holes turn the other way from the exterior.
        ...windows.map((o) => closed(corners3(o).reverse())),
      ],
    },
    fillings: openings.map((o) => closed(corners3(o))),
    base: [...base.values()].flat(),
  };
}

/** The ring with each point that lies inside one of its edges (within 1 mm) inserted there. */
function withPoints(ring: readonly Vec3[], points: readonly Vec3[]): Vec3[] {
  const open = openRing(ring);
  const out: Vec3[] = [];
  for (const [i, a] of open.entries()) {
    out.push(a);
    const b = open[(i + 1) % open.length] as Vec3;
    const d = sub(b, a);
    const length2 = dot(d, d);
    if (length2 === 0) continue;
    const inside = points
      .map((p) => ({ p, t: dot(sub(p, a), d) / length2 }))
      .filter(({ p, t }) => t > 0 && t < 1 && Math.hypot(...sub(p, lerp(a, b, t))) <= SAME)
      .filter(({ p }) => Math.hypot(...sub(p, a)) > SAME && Math.hypot(...sub(p, b)) > SAME)
      .sort((x, y) => x.t - y.t);
    out.push(...inside.map(({ p }) => p));
  }
  return [...out, out[0] as Vec3];
}

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t));

/** Whether two openings keep 1 cm apart. */
const apart = (a: Opening, b: Opening) =>
  a.offset + a.width + MIN_EDGE <= b.offset ||
  b.offset + b.width + MIN_EDGE <= a.offset ||
  a.sill + a.height + MIN_EDGE <= b.sill ||
  b.sill + b.height + MIN_EDGE <= a.sill;

type Segment2 = readonly [Vec2, Vec2];

const edges = (ring: readonly Vec2[]): Segment2[] =>
  ring.map((p, i) => [p, ring[(i + 1) % ring.length] as Vec2]);

const tooClose = (a: readonly Segment2[], b: readonly Segment2[]) =>
  a.some((s) => b.some((t) => segmentDistance(s, t) < MIN_EDGE - 1e-9));

/** Whether a point is inside a ring (even–odd). */
function contains(ring: readonly Vec2[], [x, y]: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as Vec2;
    const [xj, yj] = ring[j] as Vec2;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segmentDistance([a, b]: Segment2, [c, d]: Segment2): number {
  if (crosses(a, b, c, d)) return 0;
  return Math.min(toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b));
}

function toSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length2 = dx * dx + dy * dy;
  const t =
    length2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function crosses(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const side = (p: Vec2, q: Vec2, r: Vec2) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec3): Vec3 => scale(a, 1 / Math.hypot(...a));

/**
 * The shell as a pending `epsq openings` reshape of it leaves it: its LoD 3 polygons and
 * openings instead of those committed, so a second opening in the same change set keeps the
 * first.
 */
export function pendingShell(shell: Shell3, tree: NewFeature): Shell3 {
  const polygonsOf = (f: NewFeature) => f.geometries.flatMap((g) => g.geometry.polygons);
  return {
    ...shell,
    surfaces: shell.surfaces.map((s) => {
      const pending = tree.children.find((c) => c.feature.objectid === s.objectid)?.feature;
      if (pending === undefined) return s;
      return {
        ...s,
        lod3: polygonsOf(pending),
        fillings: pending.children.map(({ feature }) => ({
          objectid: feature.objectid,
          className: feature.className,
          polygons: polygonsOf(feature),
        })),
      };
    }),
  };
}

/**
 * A wall's frame as the 3D view draws it, Earth-centred (EPSG:4978): its origin and where a
 * metre along and up it goes. Over a wall's few metres the transform from the database CRS is
 * affine to well under a millimetre, so the view can place openings without asking PostGIS.
 */
export interface WallView {
  readonly origin: Vec3;
  readonly x: Vec3;
  readonly y: Vec3;
  /** Out of the wall, a unit vector. */
  readonly outwards: Vec3;
  readonly width: number;
  readonly height: number;
}

/** The points whose Earth-centred places give a wall's view: its origin, a metre along, a metre up. */
export const wallViewPoints = (frame: WallFrame): Vec3[] => [
  frame.origin,
  add(frame.origin, frame.x),
  add(frame.origin, frame.y),
];

/** The wall's view from `wallViewPoints` transformed to EPSG:4978. */
export function wallView(frame: WallFrame, [o, x, y]: readonly Vec3[]): WallView {
  if (o === undefined || x === undefined || y === undefined) {
    throw new Error("A wall's view needs its three points");
  }
  const [along, up] = [sub(x, o), sub(y, o)];
  const outwards = unit(cross(along, up));
  return { origin: o, x: along, y: up, outwards, width: frame.width, height: frame.height };
}

/** A point of the wall's plane in the view. */
export const inView = (view: WallView, [u, v]: Vec2): Vec3 =>
  add(view.origin, add(scale(view.x, u), scale(view.y, v)));

/** A line of sight from the camera, Earth-centred. */
export interface Ray {
  readonly origin: Vec3;
  readonly direction: Vec3;
}

/**
 * Where a ray meets the wall's plane, as a place in the wall, and how far along the ray (m);
 * undefined when it runs along the plane or meets it behind the camera.
 */
export function rayInWall(
  view: WallView,
  ray: Ray,
): { readonly at: Vec2; readonly distance: number } | undefined {
  const d = unit(ray.direction);
  const facing = dot(d, view.outwards);
  if (Math.abs(facing) < 1e-9) return undefined;
  const distance = dot(sub(view.origin, ray.origin), view.outwards) / facing;
  if (!(distance > 0)) return undefined;
  const p = sub(add(ray.origin, scale(d, distance)), view.origin);
  return {
    at: [dot(p, view.x) / dot(view.x, view.x), dot(p, view.y) / dot(view.y, view.y)],
    distance,
  };
}

/** How far (m) beyond a wall's extent a ray still finds the wall. */
const ON_WALL = 0.25;

/** The wall whose outside a ray meets first, within the wall's extent; undefined if none. */
export function wallUnderRay(
  views: ReadonlyMap<string, WallView>,
  ray: Ray,
): { readonly wall: string; readonly at: Vec2; readonly distance: number } | undefined {
  let best: { wall: string; at: Vec2; distance: number } | undefined;
  for (const [wall, view] of views) {
    if (dot(ray.direction, view.outwards) >= 0) continue;
    const hit = rayInWall(view, ray);
    if (hit === undefined || hit.distance >= (best?.distance ?? Number.POSITIVE_INFINITY)) continue;
    const [u, v] = hit.at;
    const inside =
      u >= -ON_WALL && u <= view.width + ON_WALL && v >= -ON_WALL && v <= view.height + ON_WALL;
    if (inside) best = { wall, ...hit };
  }
  return best;
}

type Rectangle = Pick<Opening, "offset" | "sill" | "width" | "height">;

/** The lines a wall's openings line up with: its ends and base, and its other openings' sides. */
function wallLines(frame: Pick<WallFrame, "width" | "height">, others: readonly Rectangle[]) {
  return {
    xs: [0, frame.width, ...others.flatMap((o) => [o.offset, o.offset + o.width])],
    ys: [0, frame.height, ...others.flatMap((o) => [o.sill, o.sill + o.height])],
  };
}

/** The shortest move within `tolerance` that puts one of `values` on one of `lines`. */
function nearestShift(values: readonly number[], lines: readonly number[], tolerance: number) {
  let best: number | undefined;
  for (const value of values) {
    for (const line of lines) {
      const shift = line - value;
      if (
        Math.abs(shift) <= tolerance &&
        Math.abs(shift) < Math.abs(best ?? Number.POSITIVE_INFINITY)
      ) {
        best = shift;
      }
    }
  }
  return best;
}

const cm = (value: number) => Math.round(value * 100) / 100;

/**
 * A point in a wall moved onto the nearest line within `tolerance` (m) along each axis: the
 * wall's ends and base, and the sides, sills and heads of its other openings; else to the
 * centimetre. `snapped` says which axes found a line.
 */
export function snapInWall(
  [u, v]: Vec2,
  frame: Pick<WallFrame, "width" | "height">,
  others: readonly Rectangle[],
  tolerance: number,
): { readonly at: Vec2; readonly snapped: readonly [boolean, boolean] } {
  const { xs, ys } = wallLines(frame, others);
  const [x, y] = [nearestShift([u], xs, tolerance), nearestShift([v], ys, tolerance)];
  return {
    at: [x === undefined ? cm(u) : u + x, y === undefined ? cm(v) : v + y],
    snapped: [x !== undefined, y !== undefined],
  };
}

/**
 * Where an opening of a known size goes with its centre at `at`: moved so a side, its sill or
 * its head lies on the nearest line within `tolerance` (as `snapInWall`), else to the
 * centimetre; never below the base.
 */
export function placeAround(
  [u, v]: Vec2,
  size: Pick<Opening, "width" | "height">,
  frame: Pick<WallFrame, "width" | "height">,
  others: readonly Rectangle[],
  tolerance: number,
): Pick<Opening, "offset" | "sill"> {
  const { xs, ys } = wallLines(frame, others);
  const [left, bottom] = [u - size.width / 2, v - size.height / 2];
  const x = nearestShift([left, left + size.width], xs, tolerance);
  const y = nearestShift([bottom, bottom + size.height], ys, tolerance);
  return {
    offset: x === undefined ? cm(left) : left + x,
    sill: Math.max(0, y === undefined ? cm(bottom) : bottom + y),
  };
}

/** How many of an opening go in a line, and how far apart (m, side to side). */
export interface Repeat {
  readonly count: number;
  readonly every: number;
}

/**
 * An opening and its copies in a grid: `across` the wall to the right and `up` it, each copy
 * a new opening with its own objectid. The opening itself comes first.
 */
export function repeatOpening(
  opening: Opening,
  across: Repeat,
  up: Repeat,
  newId: () => string,
): Opening[] {
  return Array.from({ length: up.count }, (_, j) =>
    Array.from({ length: across.count }, (_, i) =>
      i === 0 && j === 0
        ? opening
        : {
            ...opening,
            objectid: newId(),
            offset: opening.offset + i * across.every,
            sill: opening.sill + j * up.every,
          },
    ),
  ).flat();
}

/** The rectangle two opposite corners in a wall give. */
export function rectangleBetween(
  a: Vec2,
  b: Vec2,
): Pick<Opening, "offset" | "sill" | "width" | "height"> {
  const [x0, x1, y0, y1] = [
    Math.min(a[0], b[0]),
    Math.max(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[1], b[1]),
  ];
  return { offset: x0, sill: Math.max(0, y0), width: x1 - x0, height: y1 - Math.max(0, y0) };
}
