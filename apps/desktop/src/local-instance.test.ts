import { describe, expect, it } from "vitest";
import { beside } from "./local-instance.ts";

describe("beside", () => {
  it("finds pg_dump in the folder of the installation's psql", () => {
    expect(beside("/Applications/Postgres.app/Contents/Versions/18/bin/psql", "pg_dump")).toBe(
      "/Applications/Postgres.app/Contents/Versions/18/bin/pg_dump",
    );
  });

  it("keeps Windows' .exe", () => {
    expect(beside("C:/Program Files/PostgreSQL/18/bin/psql.exe", "pg_restore")).toBe(
      "C:/Program Files/PostgreSQL/18/bin/pg_restore.exe",
    );
  });
});
