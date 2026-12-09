/**
 * What `probeAccess` reads from the dev 3DCityDB for roles with fewer privileges than its
 * owner. Roles are created inside a transaction that is rolled back. Run with `pnpm test:db`.
 */
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { probeAccess } from "./access.ts";
import { databaseCrs } from "./crs.ts";
import { featureHistory } from "./history.ts";
import { seedBuilding } from "./test-support.ts";

const configured = process.env.PGHOST !== undefined;

describe.skipIf(!configured)("probeAccess on 3DCityDB", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;

  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query("begin");
    await seedBuilding(tx);
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  /** A role that may read the model, and the ledger when asked; nothing else. */
  const reader = async (name: string, ledger: boolean) => {
    await tx.query(`create role ${name}`);
    await tx.query(`grant usage on schema citydb to ${name}`);
    await tx.query(`grant select on all tables in schema citydb to ${name}`);
    if (ledger) {
      await tx.query(`grant usage on schema epsq to ${name}`);
      await tx.query(`grant select on all tables in schema epsq to ${name}`);
    }
    await tx.query(`set local role ${name}`);
  };

  it("lets the database owner edit", async () => {
    expect(await probeAccess(tx)).toMatchObject({ edit: true, ledger: true });
  });

  it("is read-only for a role that may only select, and still reads the ledger", async () => {
    await reader("epsq_test_reader", true);
    const access = await probeAccess(tx);
    expect(access).toMatchObject({ role: "epsq_test_reader", ledger: true, edit: false });
    expect(access.reason).toMatch(/epsq_test_reader may not write citydb\.feature/);
    expect((await featureHistory(tx, "epsq-test-building"))[0]?.id).toBeGreaterThan(0);
  });

  it("tells a geographic database CRS from a projected one", async () => {
    expect(await databaseCrs(tx)).toEqual({ srid: 25833, geographic: false });
    for (const srid of [4979, 6697]) {
      await tx.query("update citydb.database_srs set srid = $1", [srid]);
      expect(await databaseCrs(tx)).toEqual({ srid, geographic: true });
    }
  });

  it("reads versions without the ledger when the role may not use it", async () => {
    await reader("epsq_test_model_reader", false);
    expect(await probeAccess(tx)).toMatchObject({ ledger: false, edit: false });
    const versions = await featureHistory(tx, "epsq-test-building", false);
    expect(versions).toHaveLength(1);
    expect(versions[0]?.changeSet).toBeUndefined();
  });

  it("lets a role with the editor grants of deployment.md edit", async () => {
    const role = "epsq_test_editor";
    await tx.query(`create role ${role}`);
    await tx.query(`grant usage on schema citydb, epsq to ${role}`);
    await tx.query(`grant select on all tables in schema citydb, epsq to ${role}`);
    await tx.query(
      `grant insert on citydb.feature, citydb.property, citydb.geometry_data, citydb.appearance,
         citydb.appear_to_surface_data, citydb.surface_data_mapping, citydb.surface_data,
         citydb.tex_image to ${role}`,
    );
    await tx.query(`grant update (termination_date) on citydb.feature to ${role}`);
    await tx.query(`grant usage on all sequences in schema citydb to ${role}`);
    await tx.query(`grant insert on all tables in schema epsq to ${role}`);
    await tx.query(
      `grant update on epsq.change_set, epsq.finding, epsq.terrain, epsq.map_layer,
         epsq.facade_image to ${role}`,
    );
    await tx.query(`set local role ${role}`);
    expect(await probeAccess(tx)).toEqual({ role, ledger: true, edit: true });
  });

  it("is read-only in a read-only transaction", async () => {
    // The mode is set before a transaction's first query: start one without the seed.
    await tx.query("rollback");
    await tx.query("begin read only");
    expect(await probeAccess(tx)).toMatchObject({
      edit: false,
      reason: "the database accepts only read-only transactions",
    });
  });
});
