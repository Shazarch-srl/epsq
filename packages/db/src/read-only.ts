/**
 * A query written by someone else, a language model above all (ADR-0036), run so that it can
 * only read: one SELECT in a read-only transaction, on a connection closed afterwards.
 */
import { err, ok, type Result } from "@epsq/core";
import type pg from "pg";

/** The rows a query answered, at most the limit; `more` when it had others. */
export interface ReadRows {
  readonly columns: readonly string[];
  readonly rows: readonly Record<string, unknown>[];
  readonly more?: true;
}

/** How long a query may run, and how many rows and characters per value it answers. */
export interface ReadLimits {
  readonly rows: number;
  readonly milliseconds: number;
  readonly characters: number;
}

/**
 * Runs `text`, one SELECT (or WITH … SELECT), in a read-only transaction with a statement
 * timeout, answering at most `limits.rows` rows with long values cut. PostgreSQL's refusal
 * (syntax, permission, a write, the timeout) is returned with its message. The query is
 * wrapped as a subquery and sent with the extended protocol, so it cannot hold a second
 * statement (a COMMIT ending the read-only transaction); the connection is closed after it,
 * so nothing it set (a setting, an advisory lock) stays for the next one.
 */
export async function readOnlyQuery(
  pool: pg.Pool,
  text: string,
  limits: ReadLimits,
): Promise<Result<ReadRows, string>> {
  const statement = text.trim().replace(/;+\s*$/, "");
  if (statement === "") return err("Give one SELECT statement.");
  const client = await pool.connect();
  try {
    await client.query("begin read only");
    await client.query(`set local statement_timeout = ${Math.round(limits.milliseconds)}`);
    // JIT compiles for longer than most of these queries read.
    await client.query("set local jit = off");
    // A parameter sends it with the extended protocol, which takes one statement only.
    const result = await client.query<Record<string, unknown>>(
      `select * from (\n${statement}\n) as answer limit $1`,
      [limits.rows + 1],
    );
    const counts = result.fields.filter((f) => f.dataTypeID === INT8).map((f) => f.name);
    return ok({
      columns: result.fields.map((f) => f.name),
      rows: result.rows
        .slice(0, limits.rows)
        .map((row) => cut(asNumbers(row, counts), limits.characters)),
      ...(result.rows.length > limits.rows ? { more: true as const } : {}),
    });
  } catch (error) {
    if (isDatabaseError(error)) return err(error.message);
    throw error;
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release(true);
  }
}

/** PostgreSQL's type of 64-bit integers, which pg reads as text: `count(*)` is one. */
const INT8 = 20;

/** The 64-bit integers of `columns` as numbers, those a number holds exactly. */
function asNumbers(row: Record<string, unknown>, columns: readonly string[]) {
  const read = { ...row };
  for (const column of columns) {
    const value = read[column];
    if (typeof value === "string" && Number.isSafeInteger(Number(value)))
      read[column] = Number(value);
  }
  return read;
}

/** PostgreSQL's own refusal of a statement, which carries a SQLSTATE code. */
function isDatabaseError(error: unknown): error is Error & { readonly code: string } {
  return error instanceof Error && typeof (error as { code?: unknown }).code === "string";
}

/** A row with every value as JSON can carry it: long text cut, dates as ISO text. */
function cut(row: Record<string, unknown>, characters: number): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([name, value]) => {
      const plain =
        value instanceof Date
          ? value.toISOString()
          : typeof value === "bigint"
            ? value.toString()
            : value;
      const text = typeof plain === "string" ? plain : JSON.stringify(plain);
      return [
        name,
        text !== undefined && text.length > characters
          ? `${text.slice(0, characters)}… (${text.length} characters)`
          : plain,
      ];
    }),
  );
}
