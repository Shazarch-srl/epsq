import pg from "pg";
import { describe, expect, it, vi } from "vitest";
import { createPool } from "./pool.ts";

describe.skipIf(process.env.PGHOST === undefined)("createPool", () => {
  it("answers again after PostgreSQL closes an idle connection", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pool = createPool();
    const other = new pg.Client();
    await other.connect();
    try {
      const { rows } = await pool.query<{ pid: number }>("select pg_backend_pid() as pid");
      const lost = new Promise((resolve) => pool.once("error", resolve));
      await other.query("select pg_terminate_backend($1)", [rows[0]?.pid]);
      await lost;
      expect(logged).toHaveBeenCalledOnce();
      expect((await pool.query("select 1 as one")).rows).toEqual([{ one: 1 }]);
    } finally {
      logged.mockRestore();
      await other.end();
      await pool.end();
    }
  });
});
