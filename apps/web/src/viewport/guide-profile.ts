import type { Guide } from "./sketch.ts";

/** Half the guide's visible length in plan, in metres. */
export const GUIDE_REACH = 500;

/** The visible terrain triangles in the drawing frame, packed east, north, up. */
export interface GuideTerrain {
  readonly positions: Float64Array;
  readonly indices: ArrayLike<number>;
}

interface Sample {
  readonly at: number;
  readonly height: number;
}

interface SurfaceSpan {
  readonly start: Sample;
  readonly end: Sample;
}

/** A run of the guide along the terrain, or an interval outside its coverage. */
export type GuideSpan =
  | { readonly terrain: SurfaceSpan }
  | { readonly plane: readonly [number, number] };

// Ignore seams smaller than the precision of the terrain mesh.
const EPSILON = 0.0001;

function coordinate(data: ArrayLike<number>, index: number): number {
  const value = data[index];
  if (value === undefined) throw new RangeError("Missing terrain coordinate or index");
  return value;
}

function sliceTriangle(vertices: readonly number[], line: Float64Array): SurfaceSpan | undefined {
  const hits: Sample[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    if (a === undefined || b === undefined) throw new Error("Missing terrain triangle vertex");
    const d = coordinate(line, a + 1);
    const e = coordinate(line, b + 1);
    if (Math.abs(d) <= EPSILON) {
      hits.push({ at: coordinate(line, a), height: coordinate(line, a + 2) });
    } else if (Math.abs(e) > EPSILON && Math.sign(d) !== Math.sign(e)) {
      const t = d / (d - e);
      hits.push({
        at: coordinate(line, a) * (1 - t) + coordinate(line, b) * t,
        height: coordinate(line, a + 2) * (1 - t) + coordinate(line, b + 2) * t,
      });
    }
  }
  hits.sort((a, b) => a.at - b.at);
  const [start, end] = [hits[0], hits.at(-1)];
  return start !== undefined && end !== undefined && end.at - start.at > EPSILON
    ? { start, end }
    : undefined;
}

function surfaceSpans(guide: Guide, mesh: GuideTerrain): SurfaceSpan[] {
  const { positions, indices } = mesh;
  const {
    through: [x, y],
    along: [u, v],
  } = guide;
  const line = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const east = coordinate(positions, i) - x;
    const north = coordinate(positions, i + 1) - y;
    line[i] = east * u + north * v;
    line[i + 1] = north * u - east * v;
    line[i + 2] = coordinate(positions, i + 2);
  }
  const spans: SurfaceSpan[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = coordinate(indices, i) * 3;
    const b = coordinate(indices, i + 1) * 3;
    const c = coordinate(indices, i + 2) * 3;
    const [d, e, f] = [coordinate(line, a + 1), coordinate(line, b + 1), coordinate(line, c + 1)];
    if (Math.min(d, e, f) > EPSILON || Math.max(d, e, f) < -EPSILON) continue;
    const span = sliceTriangle([a, b, c], line);
    if (span !== undefined && span.end.at > -GUIDE_REACH && span.start.at < GUIDE_REACH) {
      spans.push(span);
    }
  }
  return spans;
}

function heightAt({ start, end }: SurfaceSpan, at: number): number {
  const t = (at - start.at) / (end.at - start.at);
  return start.height + (end.height - start.height) * t;
}

/** Cut the guide against the displayed terrain triangles, keeping planar spans in gaps. */
export function guideProfile(guide: Guide, meshes: readonly GuideTerrain[]): GuideSpan[] {
  const surfaces = meshes.flatMap((mesh) => surfaceSpans(guide, mesh));
  const events = surfaces.flatMap((surface) => [
    { at: Math.max(-GUIDE_REACH, surface.start.at), surface, enter: true },
    { at: Math.min(GUIDE_REACH, surface.end.at), surface, enter: false },
  ]);
  events.sort((a, b) => a.at - b.at);
  const active = new Set<SurfaceSpan>();
  const spans: GuideSpan[] = [];
  let from = -GUIDE_REACH;
  for (const { at, surface, enter } of events) {
    if (at - from > EPSILON) {
      appendSpans(spans, active, from, at);
      from = at;
    }
    if (enter) active.add(surface);
    else active.delete(surface);
  }
  if (GUIDE_REACH - from > EPSILON) spans.push({ plane: [from, GUIDE_REACH] });
  return spans;
}

/** Follow the higher surface where visible layers overlap, including where they cross. */
function appendSpans(
  spans: GuideSpan[],
  active: ReadonlySet<SurfaceSpan>,
  from: number,
  to: number,
): void {
  if (active.size === 0) {
    spans.push({ plane: [from, to] });
    return;
  }
  const lines = [...active].map((surface) => ({
    start: heightAt(surface, from),
    end: heightAt(surface, to),
  }));
  const breaks = [0, 1];
  lines.forEach((a, i) => {
    for (const b of lines.slice(i + 1)) {
      const before = a.start - b.start;
      const after = a.end - b.end;
      if (before * after < 0) breaks.push(before / (before - after));
    }
  });
  breaks.sort((a, b) => a - b);
  const point = (t: number): Sample => ({
    at: from + t * (to - from),
    height: Math.max(...lines.map((line) => line.start + t * (line.end - line.start))),
  });
  let start = point(0);
  for (const t of breaks.slice(1)) {
    const end = point(t);
    if (end.at - start.at <= EPSILON) continue;
    spans.push({ terrain: { start, end } });
    start = end;
  }
}
