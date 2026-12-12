/** Searching the CRSs a new model can be made in, on the dev database's PostGIS. `pnpm test:db`. */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { searchProjectedCrs } from "./crs.ts";

const configured = process.env.PGHOST !== undefined;

describe.skipIf(!configured)("searchProjectedCrs", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());

  it("finds a CRS by its EPSG code, the exact code first", async () => {
    const found = await searchProjectedCrs(pool, "EPSG:25833");
    expect(found[0]).toEqual({ srid: 25833, name: "ETRS89 / UTM zone 33N" });
  });

  it("finds a CRS by the words of its name, in any order and case", async () => {
    const found = await searchProjectedCrs(pool, "33n utm etrs89");
    expect(found.map((c) => c.srid)).toContain(25833);
  });

  it("offers compound CRSs whose plan is projected", async () => {
    expect(await searchProjectedCrs(pool, "7415")).toEqual([
      { srid: 7415, name: "Amersfoort / RD New + NAP height" },
    ]);
  });

  it("offers no geographic CRS, plain or compound", async () => {
    expect(await searchProjectedCrs(pool, "4326")).toEqual([]);
    expect(await searchProjectedCrs(pool, "6697")).toEqual([]);
  });

  it("reads % and _ in a name as letters", async () => {
    expect(await searchProjectedCrs(pool, "%")).toEqual([]);
  });
});
