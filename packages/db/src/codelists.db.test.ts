/**
 * Registering a code list against a real 3DCityDB (the dev stack), in a transaction that is
 * rolled back. Skipped when no database is configured: run with `pnpm test:db`.
 */
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerCodelist } from "./codelists.ts";
import { loadRegistry } from "./metadata.ts";

const configured = process.env.PGHOST !== undefined;
const URL = "https://example.org/epsq-test/RoofTypeTypeAdV.xml";

describe.skipIf(!configured)("code lists on 3DCityDB", () => {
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

  const list = {
    url: URL,
    type: "bldg:RoofTypeValue",
    entries: [{ code: "1000", definition: "Flachdach" }, { code: "9999" }],
  };

  it("registers a list once, and the registry reads its meanings by URL", async () => {
    expect(await registerCodelist(tx, list)).toBe(true);
    expect(await registerCodelist(tx, { ...list, entries: [{ code: "other" }] })).toBe(false);

    const codelist = (await loadRegistry(tx)).codelists.get(URL);
    expect(codelist?.types).toEqual(["bldg:RoofTypeValue"]);
    expect([...(codelist?.entries ?? [])]).toEqual([
      ["1000", "Flachdach"],
      ["9999", undefined],
    ]);
  });
});
