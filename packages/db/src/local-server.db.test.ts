import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CRS_CATALOG,
  localServerSuits,
  prepareCrsCatalog,
  readServerFacts,
} from "./local-server.ts";

const configured = process.env.PGHOST !== undefined;
const connect = async (database: string) => {
  const client = new pg.Client({ database, options: "-c client_min_messages=warning" });
  await client.connect();
  return client;
};

describe.skipIf(!configured)("the local server", () => {
  let maintenance: pg.Client;
  beforeAll(async () => {
    maintenance = await connect("postgres");
  });
  afterAll(async () => {
    await maintenance.query(`drop database if exists ${CRS_CATALOG} with (force)`);
    await maintenance.end();
  });

  it("reads the version, PostGIS and the superuser right of the development server", async () => {
    const facts = await readServerFacts(maintenance);
    expect(facts.versionNumber).toBeGreaterThanOrEqual(150000);
    expect(facts.postgis).toMatch(/^3\./);
    expect(localServerSuits(facts)).toEqual({ ok: true, value: facts.postgis });
  });

  it("makes the CRS catalog once, with PostGIS, and leaves it as it is the second time", async () => {
    await maintenance.query(`drop database if exists ${CRS_CATALOG} with (force)`);
    await prepareCrsCatalog(maintenance, connect);
    await prepareCrsCatalog(maintenance, connect);
    const catalog = await connect(CRS_CATALOG);
    const { rows } = await catalog.query("select srtext from spatial_ref_sys where srid = 25833");
    await catalog.end();
    expect(rows).toHaveLength(1);
  });
});
