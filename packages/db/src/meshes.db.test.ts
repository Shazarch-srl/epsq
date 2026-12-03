/** Point transforms against the dev 3DCityDB (PostGIS). Run with `pnpm test:db`. */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { transformPoints } from "./meshes.ts";

const configured = process.env.PGHOST !== undefined;

describe.skipIf(!configured)("transformPoints on 3DCityDB", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());

  it("goes to EPSG:4978 and back within a millimetre, keeping order", async () => {
    const points = [
      [392950, 5819700, 36],
      [392960, 5819708, 42],
    ] as const;
    const ecef = await transformPoints(pool, points, "to-ecef");
    expect(ecef).toHaveLength(2);
    // Earth-centred coordinates of Berlin are millions of metres from the origin.
    expect(Math.hypot(...(ecef[0] ?? [0, 0, 0]))).toBeGreaterThan(6_300_000);
    const back = await transformPoints(pool, ecef, "to-database");
    const error = Math.max(
      ...back.flatMap((p, i) => p.map((c, k) => Math.abs(c - (points[i]?.[k] ?? 0)))),
    );
    expect(error).toBeLessThan(0.001);
  });

  it("answers nothing for no points", async () => {
    expect(await transformPoints(pool, [], "to-ecef")).toEqual([]);
  });
});
