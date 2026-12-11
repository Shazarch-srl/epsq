import { describe, expect, it } from "vitest";
import { scriptError } from "./project.ts";

describe("scriptError", () => {
  it("keeps the message of psql's last error, without its prefix or context", () => {
    const stderr = [
      "psql:create-db.sql:22: ERROR:  The SRID 999999 is not supported.",
      "CONTEXT:  PL/pgSQL function inline_code_block line 4 at RAISE",
    ].join("\n");
    expect(scriptError(stderr)).toBe("The SRID 999999 is not supported.");
  });

  it("finds no error in output without one", () => {
    expect(scriptError("psql: warning: extra command-line argument ignored\n")).toBeUndefined();
  });
});
