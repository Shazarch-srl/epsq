/**
 * The connection check on the dev 3DCityDB: what the server reads at start and the report the
 * desktop shows. Roles are made inside a transaction that is rolled back. `pnpm test:db`.
 */
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, reportOf } from "./connection.ts";

const configured = process.env.PGHOST !== undefined;

describe.skipIf(!configured)("the connection check on 3DCityDB", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;

  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query("begin");
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  it("finds the database owner ready to edit", async () => {
    const report = reportOf(await openDatabase(tx, {}));
    expect(report).toMatchObject({ state: "ready", citydb: expect.stringMatching(/^5\./) });
    expect(report).not.toHaveProperty("reason");
  });

  it("finds a reader with the deployment guide's grants read-only, and says why", async () => {
    await tx.query("create role epsq_test_check_reader");
    await tx.query("grant usage on schema citydb, epsq to epsq_test_check_reader");
    await tx.query("grant select on all tables in schema citydb, epsq to epsq_test_check_reader");
    await tx.query("set local role epsq_test_check_reader");
    expect(reportOf(await openDatabase(tx, {}))).toMatchObject({
      state: "read-only",
      role: "epsq_test_check_reader",
      // Without citydb_pkg, the reader knows it is a 3DCityDB 5, not which release.
      citydb: "5",
      ledger: true,
      reason: expect.stringMatching(/may not write citydb/),
    });
  });

  it("refuses a profile that names a class the database does not have", async () => {
    const profile = {
      id: "test",
      version: 1,
      title: "Test",
      required: [{ class: "bldg:NoSuchClass", properties: ["bldg:function"] }],
    };
    expect(reportOf(await openDatabase(tx, { profile }))).toMatchObject({
      state: "incompatible",
      reason: expect.stringMatching(/^the profile does not fit the database/),
    });
  });
});
