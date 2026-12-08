import * as THREE from "three";

export interface Projection {
  readonly camera: THREE.PerspectiveCamera;
  readonly size: THREE.Vector2;
}

export interface ScreenPointer extends Projection {
  readonly pointer: THREE.Vector2;
}

function asScreen(clip: THREE.Vector4, size: THREE.Vector2): THREE.Vector2 {
  return new THREE.Vector2(
    ((clip.x / clip.w + 1) * size.x) / 2,
    ((1 - clip.y / clip.w) * size.y) / 2,
  );
}

/** Project a point inside the camera depth range to CSS pixels. */
export function screenPoint(
  point: THREE.Vector3,
  { camera, size }: Projection,
): THREE.Vector2 | undefined {
  const clip = new THREE.Vector4(...point.toArray(), 1)
    .applyMatrix4(camera.matrixWorldInverse)
    .applyMatrix4(camera.projectionMatrix);
  return clip.z < -clip.w || clip.z > clip.w ? undefined : asScreen(clip, size);
}

/** Find the screen-space foot and recover its world position with perspective correction. */
export function screenSegmentHit(
  from: THREE.Vector3,
  to: THREE.Vector3,
  { camera, size, pointer }: ScreenPointer,
) {
  const a = from.clone().applyMatrix4(camera.matrixWorldInverse);
  const b = to.clone().applyMatrix4(camera.matrixWorldInverse);
  const range = visibleRange(-a.z, -b.z, camera.near, camera.far);
  if (range === undefined) return undefined;
  const clip = (t: number) =>
    new THREE.Vector4(...a.clone().lerp(b, t).toArray(), 1).applyMatrix4(camera.projectionMatrix);
  const [start, end] = range.map(clip);
  if (start === undefined || end === undefined) throw new Error("Missing guide segment endpoint");
  const p = asScreen(start, size);
  const q = asScreen(end, size).sub(p);
  const t = THREE.MathUtils.clamp(pointer.clone().sub(p).dot(q) / (q.lengthSq() || 1), 0, 1);
  const u = (t * start.w) / ((1 - t) * end.w + t * start.w);
  const f = THREE.MathUtils.lerp(range[0], range[1], u);
  return {
    at: from.clone().lerp(to, f),
    fraction: f,
    distance: p.addScaledVector(q, t).distanceTo(pointer),
  };
}

function visibleRange(
  a: number,
  b: number,
  near: number,
  far: number,
): [number, number] | undefined {
  if (Math.max(a, b) < near || Math.min(a, b) > far) return undefined;
  const t = (depth: number) => (depth - a) / (b - a);
  return [a < near ? t(near) : a > far ? t(far) : 0, b < near ? t(near) : b > far ? t(far) : 1];
}
