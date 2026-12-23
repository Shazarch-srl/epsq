import type { Vec3 } from "@epsq/geometry";
import { send } from "./api.ts";

/** Points between the database CRS and Earth-centred coordinates, by the server (PostGIS). */
export async function transform(
  points: readonly Vec3[],
  to: "ecef" | "database",
  signal?: AbortSignal,
) {
  const sent = await send<{ points: Vec3[] }>("POST", "/transform", { to, points }, signal);
  return sent.ok ? sent.data.points : undefined;
}
