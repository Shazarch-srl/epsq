import { describe, expect, it } from "vitest";
import { type DatabaseFacts, openableCityDb } from "./database-facts.ts";

const citydb5: DatabaseFacts = {
  postgis: "3.4.3",
  citydbSchema: "3dcitydb-5",
  citydbVersion: "5.1.4",
  encrypted: false,
};

describe("openableCityDb", () => {
  it("opens a 3DCityDB 5 in the citydb schema", () => {
    expect(openableCityDb(citydb5)).toEqual({ ok: true, value: "5.1.4" });
  });

  it("opens a 3DCityDB 5 whose exact version the role may not read", () => {
    const { citydbVersion: _, ...facts } = citydb5;
    expect(openableCityDb(facts)).toEqual({ ok: true, value: "5" });
  });

  it("refuses a database without PostGIS", () => {
    const { postgis: _, ...facts } = citydb5;
    expect(openableCityDb(facts)).toEqual({
      ok: false,
      error: "the database has no PostGIS extension",
    });
  });

  it("refuses a database with no citydb schema", () => {
    expect(openableCityDb({ ...citydb5, citydbSchema: "missing" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^the database has no citydb schema/),
    });
  });

  it("refuses a 3DCityDB of another major version, naming it", () => {
    expect(openableCityDb({ ...citydb5, citydbSchema: "other", citydbVersion: "4.4.0" })).toEqual({
      ok: false,
      error: "EPSq reads 3DCityDB 5; this database is 3DCityDB 4.4.0",
    });
  });

  it("refuses a citydb schema without a 3DCityDB 5 model", () => {
    const { citydbVersion: _, ...facts } = citydb5;
    expect(openableCityDb({ ...facts, citydbSchema: "other" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/does not hold a 3DCityDB 5/),
    });
  });
});
