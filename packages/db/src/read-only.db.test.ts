/**
 * Queries that can only read, against the dev 3DCityDB. Run with `pnpm test:db`.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readOnlyQuery } from "./read-only.ts";

const configured = process.env.PGHOST !== undefined;

describe.skipIf(!configured)("readOnlyQuery on 3DCityDB", () => {
  let pool: pg.Pool;
  const limits = { rows: 2, milliseconds: 2000, characters: 20 };

  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());

  it("answers the columns and at most the rows asked, with long values cut", async () => {
    const answer = await readOnlyQuery(
      pool,
      "select n, repeat('x', 30) as long from generate_series(1, 3) n;",
      limits,
    );
    expect(answer).toEqual({
      ok: true,
      value: {
        columns: ["n", "long"],
        rows: [
          { n: 1, long: `${"x".repeat(20)}… (30 characters)` },
          { n: 2, long: `${"x".repeat(20)}… (30 characters)` },
        ],
        more: true,
      },
    });
  });

  it("answers counts as numbers", async () => {
    const answer = await readOnlyQuery(pool, "select count(*) from generate_series(1, 3)", limits);
    expect(answer).toEqual({ ok: true, value: { columns: ["count"], rows: [{ count: 3 }] } });
  });

  it("refuses to write, even through a function", async () => {
    const answer = await readOnlyQuery(pool, "select nextval('citydb.feature_seq')", limits);
    expect(answer).toMatchObject({ ok: false, error: /read-only transaction/ });
  });

  it("refuses a second statement that would end the read-only transaction", async () => {
    const answer = await readOnlyQuery(pool, "select 1; commit; select 2", limits);
    expect(answer.ok).toBe(false);
  });

  it("stops a query that runs past its time", async () => {
    const answer = await readOnlyQuery(pool, "select pg_sleep(1)", {
      ...limits,
      milliseconds: 50,
    });
    expect(answer).toMatchObject({ ok: false, error: /statement timeout/ });
  });

  it("refuses an empty statement", async () => {
    expect(await readOnlyQuery(pool, " ; ", limits)).toEqual({
      ok: false,
      error: "Give one SELECT statement.",
    });
  });
});
