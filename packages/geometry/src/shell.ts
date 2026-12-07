/**
 * Topology of a shell given as polygons (ISO 19107 Solid exterior shell), as val3dity checks
 * it: closed, 2-manifold, connected, consistently and outwardly oriented. Vertices closer than
 * the snap tolerance are the same vertex (val3dity's snap_tol).
 */
import { openRing, type Polygon, type Vec3 } from "./planarity.ts";
import { triangulate } from "./triangulate.ts";

export interface ShellAnalysis {
  /** Edges used by only one polygon: holes in the shell (val3dity 302). */
  readonly holeEdges: number;
  /** Edges used by more than two polygons (val3dity 303). */
  readonly nonManifoldEdges: number;
  /** Where those edges are: the hole edges, then the non-manifold ones, as written first. */
  readonly edgesAt: {
    readonly holes: readonly Segment[];
    readonly nonManifold: readonly Segment[];
  };
  /** Groups of polygons connected by shared edges (more than 1: val3dity 305). */
  readonly components: number;
  /** Polygons oriented against the rest of their component (val3dity 307). */
  readonly flipped: readonly number[];
  /** Enclosed volume (m³): negative when the polygons face inward (val3dity 405). */
  readonly volume: number;
}

/** A straight edge between two points. */
export type Segment = readonly [Vec3, Vec3];

/** Analyse a shell's edges and volume; rings may be closed or open. */
export function analyseShell(polygons: readonly Polygon[], snapTolerance = 0.001): ShellAnalysis {
  const origin = polygons[0]?.exterior[0] ?? [0, 0, 0];
  const key = (p: Vec3) =>
    p.map((c, i) => Math.round((c - (origin[i] as number)) / snapTolerance)).join(",");

  // Undirected edge → the polygons using it and the direction each walks it.
  const edges = new Map<string, { polygon: number; forward: boolean }[]>();
  const where = new Map<string, Segment>();
  polygons.forEach((polygon, index) => {
    for (const ring of [polygon.exterior, ...(polygon.interiors ?? [])].map(openRing)) {
      ring.forEach((a, i) => {
        const [ka, kb] = [key(a), key(ring[(i + 1) % ring.length] as Vec3)];
        if (ka === kb) return;
        const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        edges.set(id, [...(edges.get(id) ?? []), { polygon: index, forward: ka < kb }]);
        if (!where.has(id)) where.set(id, [a, ring[(i + 1) % ring.length] as Vec3]);
      });
    }
  });

  const holes: Segment[] = [];
  const nonManifold: Segment[] = [];
  // Neighbours, and whether the two walk their shared edge opposite ways (consistent).
  const neighbours = polygons.map(() => [] as { other: number; consistent: boolean }[]);
  // Pieces: polygons joined by any shared edge, manifold or not.
  const piece = polygons.map((_, i) => i);
  const root = (i: number): number => {
    while (piece[i] !== i) i = piece[i] as number;
    return i;
  };
  for (const [id, uses] of edges) {
    const segment = where.get(id) as Segment; // Set with the edge, above.
    if (uses.length === 1) holes.push(segment);
    if (uses.length > 2) nonManifold.push(segment);
    for (const use of uses.slice(1)) piece[root(use.polygon)] = root(uses[0]?.polygon ?? 0);
    if (uses.length !== 2) continue;
    const [a, b] = uses as [
      { polygon: number; forward: boolean },
      { polygon: number; forward: boolean },
    ];
    const consistent = a.forward !== b.forward;
    neighbours[a.polygon]?.push({ other: b.polygon, consistent });
    neighbours[b.polygon]?.push({ other: a.polygon, consistent });
  }

  // Polygons joined by manifold edges get a parity relative to the group's first; the
  // minority of each group is flipped.
  const parity = new Map<number, boolean>();
  const flipped: number[] = [];
  for (let start = 0; start < polygons.length; start++) {
    if (parity.has(start)) continue;
    parity.set(start, false);
    const members = [start];
    for (let i = 0; i < members.length; i++) {
      const current = members[i] as number;
      for (const { other, consistent } of neighbours[current] ?? []) {
        if (parity.has(other)) continue;
        const flippedHere = parity.get(current) === true;
        parity.set(other, consistent ? flippedHere : !flippedHere);
        members.push(other);
      }
    }
    const odd = members.filter((m) => parity.get(m));
    flipped.push(
      ...(odd.length * 2 > members.length ? members.filter((m) => !parity.get(m)) : odd),
    );
  }

  return {
    holeEdges: holes.length,
    nonManifoldEdges: nonManifold.length,
    edgesAt: { holes, nonManifold },
    components: new Set(polygons.map((_, i) => root(i))).size,
    flipped: flipped.sort((a, b) => a - b),
    volume: signedVolume(polygons, origin),
  };
}

/** Divergence theorem over each polygon's triangles, relative to `origin` for precision. */
function signedVolume(polygons: readonly Polygon[], origin: Vec3): number {
  let six = 0;
  for (const polygon of polygons) {
    const { vertices, indices } = triangulate(polygon);
    const local = vertices.map((p): Vec3 => [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]]);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => local[indices[i + k] as number] as Vec3) as [
        Vec3,
        Vec3,
        Vec3,
      ];
      six +=
        a[0] * (b[1] * c[2] - b[2] * c[1]) -
        a[1] * (b[0] * c[2] - b[2] * c[0]) +
        a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
  }
  return six / 6;
}
