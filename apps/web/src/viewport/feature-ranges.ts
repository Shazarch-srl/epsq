/**
 * The features of a mesh batch at every level (a building, its parts, their surfaces): where
 * each one's vertices are, which top-level feature holds it, and which level a click selects
 * (docs/ux/guidelines.md, "Selection across levels").
 */
import type { MeshBatch, Vec3 } from "@epsq/geometry";
import type { ShownSurface } from "./viewport.ts";

/** The vertices of one feature in a mesh batch, its contained features' included. */
export interface FeatureRange {
  readonly start: number;
  readonly count: number;
}

type Hierarchy = Pick<MeshBatch, "features">;

/** For each feature of a batch, by index: the index of its top-level feature. */
export function rootsOf(batch: Hierarchy): Uint32Array {
  const roots = new Uint32Array(batch.features.length);
  batch.features.forEach((feature, i) => {
    // A containing feature comes before its parts, so its root is already known.
    roots[i] = feature.parent === undefined ? i : (roots[feature.parent] ?? i);
  });
  return roots;
}

/** A feature and the features that contain it, from the top-level one down to it. */
export function chainOf(batch: Hierarchy, index: number): number[] {
  const chain: number[] = [];
  for (let i: number | undefined = index; i !== undefined; i = batch.features[i]?.parent) {
    chain.unshift(i);
  }
  return chain;
}

/**
 * Vertex range of each feature, by FEATURE id, at every level: a building's range covers its
 * parts and their surfaces. Relies on each feature's vertices being contiguous, as
 * `readMeshes` orders features depth first; a split feature spans from its first run to its last.
 */
export function featureRanges(batch: Pick<MeshBatch, "features" | "featureIndex">) {
  const runs = new Map<number, { start: number; end: number }>();
  let start = 0;
  for (let i = 1; i <= batch.featureIndex.length; i++) {
    const current = batch.featureIndex[start];
    if (i < batch.featureIndex.length && batch.featureIndex[i] === current) continue;
    for (const index of current === undefined ? [] : chainOf(batch, current)) {
      const run = runs.get(index);
      runs.set(index, {
        start: Math.min(run?.start ?? start, start),
        end: Math.max(run?.end ?? i, i),
      });
    }
    start = i;
  }
  const ranges = new Map<number, FeatureRange>();
  for (const [index, run] of runs) {
    const id = batch.features[index]?.id;
    if (id !== undefined) ranges.set(id, { start: run.start, count: run.end - run.start });
  }
  return ranges;
}

/**
 * The batch's triangles, less those of top-level features whose class is in `hidden` and of
 * features in `replaced` (by objectid, e.g. a part a draft reshapes), with what they contain.
 */
export function visibleIndices(
  batch: Pick<MeshBatch, "features" | "featureIndex" | "indices">,
  hidden: ReadonlySet<string>,
  replaced: ReadonlySet<string> = new Set(),
): Uint32Array {
  if (hidden.size === 0 && replaced.size === 0) return batch.indices;
  const roots = rootsOf(batch);
  const shown: boolean[] = [];
  batch.features.forEach((feature, i) => {
    const root = batch.features[roots[i] ?? i];
    // A containing feature comes first, so whether it is shown is already known.
    shown[i] =
      root !== undefined &&
      !hidden.has(root.className) &&
      !replaced.has(feature.objectid) &&
      (feature.parent === undefined || shown[feature.parent] === true);
  });
  const keep: number[] = [];
  for (let i = 0; i < batch.indices.length; i += 3) {
    const a = batch.indices[i] ?? 0;
    if (!shown[batch.featureIndex[a] ?? 0]) continue;
    keep.push(a, batch.indices[i + 1] ?? 0, batch.indices[i + 2] ?? 0);
  }
  return Uint32Array.from(keep);
}

/**
 * The triangles of the features in `objectids` (e.g. the parts drafts replace) with what they
 * contain: the shape they had, to draw as an outline over the drafts.
 */
export function featureIndices(
  batch: Pick<MeshBatch, "features" | "featureIndex" | "indices">,
  objectids: ReadonlySet<string>,
): Uint32Array {
  if (objectids.size === 0) return new Uint32Array();
  const inside: boolean[] = [];
  batch.features.forEach((feature, i) => {
    // A containing feature comes first, so whether it is inside is already known.
    inside[i] =
      objectids.has(feature.objectid) ||
      (feature.parent !== undefined && inside[feature.parent] === true);
  });
  const keep: number[] = [];
  for (let i = 0; i < batch.indices.length; i += 3) {
    const a = batch.indices[i] ?? 0;
    if (!inside[batch.featureIndex[a] ?? 0]) continue;
    keep.push(a, batch.indices[i + 1] ?? 0, batch.indices[i + 2] ?? 0);
  }
  return Uint32Array.from(keep);
}

/**
 * The feature a click on a surface of `owner` selects, by index, given the selected feature:
 * - with `deep` (⌘ or Ctrl held), the surface's own feature;
 * - on the selection or inside it, one level further in when `further` (a second, separate
 *   click), else the selection again;
 * - beside the selection, inside the feature that contains it, the feature at its level;
 * - anywhere else, the top-level feature.
 * With a group selected, a click on one of its members picks that member (Shift toggles it)
 * and one beside them picks at their level.
 */
export function levelOf(
  batch: Hierarchy,
  owner: number,
  selected: number | readonly number[] | undefined,
  options: { readonly deep: boolean; readonly further: boolean },
): number {
  const chain = chainOf(batch, owner);
  if (options.deep) return owner;
  if (typeof selected !== "number" && selected !== undefined) {
    const member = chain.find((i) => selected.includes(i));
    return member ?? levelOf(batch, owner, selected[0], options);
  }
  const at = selected === undefined ? -1 : chain.indexOf(selected);
  if (at >= 0) return chain[options.further ? Math.min(at + 1, chain.length - 1) : at] ?? owner;
  const parent = selected === undefined ? undefined : batch.features[selected]?.parent;
  const inside = parent === undefined ? -1 : chain.indexOf(parent);
  return chain[inside + 1] ?? owner;
}

/**
 * What Alt+click selects among the features along a line of sight, nearest first, each at the
 * level a click there selects: the one after `current` when it is on the line, else the one
 * behind the nearest (what a plain click selects); after the last, the nearest again.
 */
export function nextBehind(
  along: readonly number[],
  current: number | undefined,
): number | undefined {
  const distinct = [...new Set(along)];
  const at = current === undefined ? -1 : distinct.indexOf(current);
  return at < 0 ? (distinct[1] ?? distinct[0]) : (distinct[at + 1] ?? distinct[0]);
}

/** The corners of a feature's own triangles, Earth-centred, and the mean of their normals. */
export function shownSurface(
  { positions, normals, origin }: MeshBatch,
  range: FeatureRange,
): ShownSurface {
  const facing: [number, number, number] = [0, 0, 0];
  const corners = Array.from({ length: range.count }, (_, k): Vec3 => {
    const i = 3 * (range.start + k);
    for (const c of [0, 1, 2] as const) facing[c] += normals[i + c] ?? 0;
    return [
      (positions[i] ?? 0) + origin[0],
      (positions[i + 1] ?? 0) + origin[1],
      (positions[i + 2] ?? 0) + origin[2],
    ];
  });
  return { corners, facing };
}
