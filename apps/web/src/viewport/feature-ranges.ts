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
