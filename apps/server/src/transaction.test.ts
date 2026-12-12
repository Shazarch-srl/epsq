import type pg from "pg";
import { describe, expect, it } from "vitest";
import { poolTransact } from "./transaction.ts";

/** A pool of one client that records its statements, and fails those `failing` names. */
function fakePool(failing: Readonly<Record<string, Error>> = {}) {
  const statements: string[] = [];
  const released: (Error | undefined)[] = [];
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      const error = failing[sql];
      if (error !== undefined) throw error;
      return { rows: [] };
    },
    release: (broken?: Error) => released.push(broken),
  };
  // Only what poolTransact uses of a pool.
  const pool = { connect: async () => client } as unknown as pg.Pool;
  return { pool, statements, released };
}

describe("poolTransact", () => {
  it("commits work that succeeds and rolls back an expected failure", async () => {
    const { pool, statements, released } = fakePool();
    await poolTransact(pool)(async () => ({ ok: true, value: 1 }));
    await poolTransact(pool)(async () => ({ ok: false, status: 409, error: "no" }));
    expect(statements).toEqual(["begin", "commit", "begin", "rollback"]);
    expect(released).toEqual([undefined, undefined]);
  });

  it("throws the error that broke the connection, and takes the client out of the pool", async () => {
    const lost = new Error("cannot roll back: the connection is closed");
    const { pool, released } = fakePool({ rollback: lost });
    const work = poolTransact(pool)(async () => {
      throw new Error("the server closed the connection");
    });
    await expect(work).rejects.toThrow("the server closed the connection");
    expect(released).toEqual([lost]);
  });
});
