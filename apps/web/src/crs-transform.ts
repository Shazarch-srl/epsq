import type { Vec3 } from "@epsq/geometry";
import { send } from "./api.ts";

/** Most points `/transform` takes at once. */
const POINTS_PER_REQUEST = 20_000;

/**
 * Points between the database CRS and Earth-centred coordinates, by the server (PostGIS), in
 * order; undefined when it does not answer for all of them.
 */
export async function transform(
  points: readonly Vec3[],
  to: "ecef" | "database",
  signal?: AbortSignal,
): Promise<Vec3[] | undefined> {
  const moved: Vec3[] = [];
  for (let at = 0; at < points.length; at += POINTS_PER_REQUEST) {
    const batch = points.slice(at, at + POINTS_PER_REQUEST);
    const sent = await send<{ points: Vec3[] }>(
      "POST",
      "/transform",
      { to, points: batch },
      signal,
    );
    if (!sent.ok || sent.data.points.length !== batch.length) return undefined;
    for (const point of sent.data.points) moved.push(point);
  }
  return moved;
}
