import { describe, expect, it } from "vitest";
import { localServerSuits, type ServerFacts } from "./local-server.ts";

const postgres17: ServerFacts = {
  version: "17.2",
  versionNumber: 170002,
  superuser: true,
  postgis: "3.5.2",
};

describe("localServerSuits", () => {
  it("accepts PostgreSQL 15 or later with PostGIS 3.3 or later, signed in as a superuser", () => {
    expect(localServerSuits(postgres17)).toEqual({ ok: true, value: "3.5.2" });
    expect(
      localServerSuits({ ...postgres17, version: "15.0", versionNumber: 150000, postgis: "3.3.0" }),
    ).toMatchObject({ ok: true });
  });

  it("refuses a PostgreSQL older than 3DCityDB needs, naming its version", () => {
    expect(localServerSuits({ ...postgres17, version: "14.13", versionNumber: 140013 })).toEqual({
      ok: false,
      error: "3DCityDB needs PostgreSQL 15 or later; this computer has PostgreSQL 14.13",
    });
  });

  it("refuses a PostgreSQL without PostGIS", () => {
    const { postgis: _, ...facts } = postgres17;
    expect(localServerSuits(facts)).toEqual({
      ok: false,
      error: "PostGIS is not installed for this PostgreSQL",
    });
  });

  it("refuses a PostGIS older than 3.3", () => {
    expect(localServerSuits({ ...postgres17, postgis: "3.2.7" })).toMatchObject({
      ok: false,
      error: expect.stringContaining("PostGIS 3.3 or later"),
    });
  });

  it("refuses an account that may not add PostGIS", () => {
    expect(localServerSuits({ ...postgres17, superuser: false })).toMatchObject({
      ok: false,
      error: expect.stringContaining("not a superuser"),
    });
  });
});
