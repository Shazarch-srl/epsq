import { err, ok } from "@epsq/core";
import { describe, expect, it, vi } from "vitest";
import { localProject, savedConnection } from "./projects.ts";
import { recentMenu } from "./recent-menu.ts";

const mitte = localProject("0f8e2c1a-7b6d-4c3e-9a10-5e4f3d2c1b0a", {
  name: "Mitte survey",
  srid: 25833,
  person: "Ada Lovelace",
});
const city = savedConnection("c1", {
  name: "City model",
  host: "db.example.org",
  port: 5432,
  database: "citymodel",
  user: "epsq_reader",
  password: "not saved here",
  person: "Ada Lovelace",
});

describe("recentMenu", () => {
  it("lists saved projects in their order, with where each is, the open one checked", () => {
    const items = recentMenu(ok([city, mitte]), mitte.id, () => undefined);
    expect(items.map(({ label, sublabel, checked }) => ({ label, sublabel, checked }))).toEqual([
      { label: "City model", sublabel: "citymodel on db.example.org", checked: false },
      { label: "Mitte survey", sublabel: "Local project · EPSG:25833", checked: true },
    ]);
  });

  it("tells which project was chosen", () => {
    const choose = vi.fn();
    const [first] = recentMenu(ok([city, mitte]), undefined, choose);
    first?.click?.({} as never, undefined, {} as never);
    expect(choose).toHaveBeenCalledWith("c1");
  });

  it("lists ten at most, as the start screen lists them all", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...city, id: `c${i}` }));
    expect(recentMenu(ok(many), undefined, () => undefined)).toHaveLength(10);
  });

  it("says when there is no project yet", () => {
    expect(recentMenu(ok([]), undefined, () => undefined)).toEqual([
      { label: "No projects yet", enabled: false },
    ]);
  });

  it("says when the saved list cannot be read, and leaves the reason to the start screen", () => {
    expect(recentMenu(err("the file is damaged"), undefined, () => undefined)).toEqual([
      { label: "Projects could not be read: see Open…", enabled: false },
    ]);
  });
});
