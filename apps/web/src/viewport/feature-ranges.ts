import type { MeshBatch } from "@gromatica/geometry";

/** The vertices of one feature in a mesh batch. */
export interface FeatureRange {
  readonly start: number;
  readonly count: number;
}

/**
 * Vertex range of each feature, by FEATURE id. Relies on a feature's vertices being
 * contiguous, as `readMeshes` orders surfaces by feature; a split feature keeps its last run.
 */
export function featureRanges(batch: Pick<MeshBatch, "features" | "featureIndex">) {
  const ranges = new Map<number, FeatureRange>();
  let start = 0;
  for (let i = 1; i <= batch.featureIndex.length; i++) {
    const current = batch.featureIndex[start];
    if (i < batch.featureIndex.length && batch.featureIndex[i] === current) continue;
    const id = current === undefined ? undefined : batch.features[current]?.id;
    if (id !== undefined) ranges.set(id, { start, count: i - start });
    start = i;
  }
  return ranges;
}

/** The batch's triangles, less those of features whose class is in `hidden`. */
export function visibleIndices(
  batch: Pick<MeshBatch, "features" | "featureIndex" | "indices">,
  hidden: ReadonlySet<string>,
): Uint32Array {
  if (hidden.size === 0) return batch.indices;
  const shown = batch.features.map((f) => !hidden.has(f.className));
  const keep: number[] = [];
  for (let i = 0; i < batch.indices.length; i += 3) {
    const a = batch.indices[i] ?? 0;
    if (!shown[batch.featureIndex[a] ?? 0]) continue;
    keep.push(a, batch.indices[i + 1] ?? 0, batch.indices[i + 2] ?? 0);
  }
  return Uint32Array.from(keep);
}
