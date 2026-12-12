import type { Queryable } from "@epsq/db";
import type pg from "pg";

/** What a unit of work answers: a value, or an expected failure with its HTTP status. */
export type Outcome<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly status: 400 | 401 | 404 | 409 | 422;
      readonly error: string;
      readonly details?: unknown;
    };

/** Runs work in one transaction; it is rolled back when the work fails or throws. */
export type Transact = <T>(work: (tx: Queryable) => Promise<Outcome<T>>) => Promise<Outcome<T>>;

/**
 * A transaction per call on a pooled connection. When the connection itself breaks, it leaves the
 * pool and the caller gets the error that broke it.
 */
export function poolTransact(pool: pg.Pool): Transact {
  return async (work) => {
    const client = await pool.connect();
    let broken: Error | undefined;
    try {
      await client.query("begin");
      const outcome = await work(client);
      await client.query(outcome.ok ? "commit" : "rollback");
      return outcome;
    } catch (error) {
      await client.query("rollback").catch((lost: Error) => {
        broken = lost;
      });
      throw error;
    } finally {
      client.release(broken);
    }
  };
}

/** Savepoints on one client already in a transaction: lets tests roll everything back. */
export function savepointTransact(client: Queryable): Transact {
  return async (work) => {
    await client.query("savepoint work");
    try {
      const outcome = await work(client);
      await client.query(outcome.ok ? "release savepoint work" : "rollback to savepoint work");
      return outcome;
    } catch (error) {
      await client.query("rollback to savepoint work");
      throw error;
    }
  };
}
