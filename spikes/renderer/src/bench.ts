/**
 * Renderer-independent benchmark for ADR-0009: both engines get the same data, the same
 * camera path, the same edits and the same pick targets. Results are printed in the page.
 */
import { decodeMeshBatch, type MeshBatch, type Vec3 } from "@groma/geometry";

/** Camera pose in the batch frame (EPSG:4978 offsets from `batch.origin`). */
export interface Pose {
  readonly position: Vec3;
  readonly direction: Vec3;
  readonly up: Vec3;
}

export interface Engine {
  readonly name: string;
  load(batch: MeshBatch): Promise<void>;
  setPose(pose: Pose): void;
  render(): void;
  /** Positions of vertices [start, start + count) changed in `batch.positions`. */
  applyEdit(feature: number, start: number, count: number): void;
  /** Feature index and position (batch frame) at the canvas centre, if anything is hit. */
  pickCenter(): { feature?: number; position?: Vec3 };
}

const BBOX = "390990,5819990,392800,5821800";
const FEATURES = Number(new URLSearchParams(location.search).get("n") ?? 5000);

/** Run every measurement and print the results; a failure is printed as a result too. */
export async function run(engine: Engine): Promise<void> {
  try {
    await measure(engine);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const out = document.getElementById("results");
    if (out !== null)
      out.textContent += `RESULTS ${JSON.stringify({ engine: engine.name, error: message })}\n`;
    throw error;
  }
}

async function measure(engine: Engine): Promise<void> {
  const out = document.getElementById("results");
  const log = (line: string) => {
    if (out !== null) out.textContent += `${line}\n`;
    console.log(line);
  };
  const results: Record<string, unknown> = { engine: engine.name, features: FEATURES };

  let t = performance.now();
  const response = await fetch(`/api/meshes?bbox=${BBOX}&limit=${FEATURES}`);
  const batch = decodeMeshBatch(await response.arrayBuffer());
  results.fetchDecodeMs = Math.round(performance.now() - t);
  results.triangles = batch.indices.length / 3;

  const frame = enuFrame(batch.origin);
  const ranges = featureRanges(batch);
  t = performance.now();
  await engine.load(batch);
  engine.setPose(orbit(frame, 0));
  engine.render();
  await nextFrame();
  results.loadToFirstFrameMs = Math.round(performance.now() - t);
  log(`loaded ${batch.features.length} features in ${results.loadToFirstFrameMs} ms`);

  // Frame time: one orbit, measuring rAF intervals and the render call's CPU time.
  const intervals: number[] = [];
  const cpu: number[] = [];
  let last = performance.now();
  const end = last + 8000;
  while (performance.now() < end) {
    const now = await nextFrame();
    intervals.push(now - last);
    last = now;
    engine.setPose(orbit(frame, (now - (end - 8000)) / 8000));
    const c = performance.now();
    engine.render();
    cpu.push(performance.now() - c);
  }
  results.frameIntervalMs = stats(intervals);
  results.renderCpuMs = stats(cpu);
  log(`frames: ${JSON.stringify(results.frameIntervalMs)}`);

  // Edit latency: raise the upper vertices of a building by 3 m ("move vertex, re-extrude").
  const editMs: number[] = [];
  const editCpu: number[] = [];
  for (let k = 0; k < 20; k++) {
    const feature = (k * 251) % batch.features.length;
    const range = ranges[feature];
    if (range === undefined) continue;
    raise(batch, frame.up, range.start, range.count, 3);
    const e = performance.now();
    engine.applyEdit(feature, range.start, range.count);
    engine.render();
    editCpu.push(performance.now() - e);
    await nextFrame();
    editMs.push(performance.now() - e);
  }
  results.editToFrameMs = stats(editMs);
  results.editCpuMs = stats(editCpu);
  log(`edits: ${JSON.stringify(results.editToFrameMs)}`);

  // Picking: look straight down at 50 roof points from 150 m and pick the canvas centre.
  const roofClass = batch.classes.findIndex((c) => c.endsWith("RoofSurface"));
  const errors: number[] = [];
  const pickMs: number[] = [];
  let wrongFeature = 0;
  for (let k = 0; k < 50; k++) {
    const target = roofPoint(batch, roofClass, (k * 7919) % (batch.indices.length / 3));
    if (target === undefined) continue;
    engine.setPose(lookDown(frame, target.point, 150));
    engine.render();
    await nextFrame();
    const p = performance.now();
    const hit = engine.pickCenter();
    pickMs.push(performance.now() - p);
    if (hit.feature !== target.feature) wrongFeature++;
    if (hit.position !== undefined) errors.push(distance(hit.position, target.point) * 1000);
  }
  results.pickErrorMm = stats(errors);
  results.pickMs = stats(pickMs);
  results.pickWrongFeature = wrongFeature;
  results.pickMissed = 50 - errors.length;
  log(`picking: ${JSON.stringify(results.pickErrorMm)} mm`);

  const memory = (performance as { memory?: { usedJSHeapSize: number } }).memory;
  if (memory !== undefined) results.jsHeapMB = Math.round(memory.usedJSHeapSize / 1e6);
  log(`RESULTS ${JSON.stringify(results)}`);
}

interface EnuFrame {
  readonly east: Vec3;
  readonly north: Vec3;
  readonly up: Vec3;
}

/** East/north/up unit vectors at an Earth-centred point (spherical approximation is enough). */
function enuFrame([x, y, z]: Vec3): EnuFrame {
  const up = normalize([x, y, z]);
  const east = normalize([-y, x, 0]);
  return { east, north: crossV(up, east), up };
}

function orbit(f: EnuFrame, turn: number): Pose {
  const angle = turn * 2 * Math.PI;
  const [r, h] = [1400, 900];
  const position = add(
    add(scale(f.east, Math.cos(angle) * r), scale(f.north, Math.sin(angle) * r)),
    scale(f.up, h),
  );
  const direction = normalize(scale(position, -1));
  return { position, direction, up: normalize(crossV(crossV(direction, f.up), direction)) };
}

function lookDown(f: EnuFrame, point: Vec3, height: number): Pose {
  return { position: add(point, scale(f.up, height)), direction: scale(f.up, -1), up: f.north };
}

function featureRanges(batch: MeshBatch): { start: number; count: number }[] {
  const ranges: { start: number; count: number }[] = [];
  batch.featureIndex.forEach((feature, vertex) => {
    const range = ranges[feature];
    if (range === undefined) ranges[feature] = { start: vertex, count: 1 };
    else range.count = vertex - range.start + 1;
  });
  return ranges;
}

function raise(batch: MeshBatch, up: Vec3, start: number, count: number, metres: number) {
  const p = batch.positions;
  let low = Number.POSITIVE_INFINITY;
  for (let i = start; i < start + count; i++) {
    low = Math.min(low, dot(vertex(p, i), up));
  }
  for (let i = start; i < start + count; i++) {
    if (dot(vertex(p, i), up) - low < 0.5) continue;
    const [x, y, z] = vertex(p, i);
    p.set([x + up[0] * metres, y + up[1] * metres, z + up[2] * metres], i * 3);
  }
}

function roofPoint(batch: MeshBatch, roofClass: number, triangle: number) {
  for (let t = triangle; t < batch.indices.length / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => batch.indices[t * 3 + k] ?? 0);
    if (a === undefined || b === undefined || c === undefined) continue;
    if (batch.classIndex[a] !== roofClass) continue;
    const point = scale(
      add(add(vertex(batch.positions, a), vertex(batch.positions, b)), vertex(batch.positions, c)),
      1 / 3,
    );
    return { point, feature: batch.featureIndex[a] };
  }
  return undefined;
}

const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) =>
    Number((sorted[Math.floor(q * (sorted.length - 1))] ?? Number.NaN).toFixed(2));
  return { n: values.length, median: at(0.5), p95: at(0.95), max: at(1) };
}

const vertex = (p: Float32Array, i: number): Vec3 => [
  p[i * 3] ?? 0,
  p[i * 3 + 1] ?? 0,
  p[i * 3 + 2] ?? 0,
];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const normalize = (a: Vec3): Vec3 => scale(a, 1 / Math.hypot(...a));
const crossV = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
