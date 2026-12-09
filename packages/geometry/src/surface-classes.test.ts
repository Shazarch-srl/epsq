import { describe, expect, it } from "vitest";
import { buildBuilding, CLASS_OF } from "./building.ts";
import type { NewFeature } from "./feature-tree.ts";
import { toFootprint } from "./footprint.ts";
import type { Shell3 } from "./openings.ts";
import { analyseShell } from "./shell.ts";
import { classifySurfaces, type SurfaceClassesInput } from "./surface-classes.ts";

/** A 12 × 8 m flat-roofed house as the building tool makes it, its ground read as a wall. */
const house = (() => {
  const footprint = toFootprint([
    [0, 0],
    [12, 0],
    [12, 8],
    [0, 8],
  ]);
  if (!footprint.ok) throw new Error("footprint");
  const built = buildBuilding({
    objectid: "house",
    footprint: footprint.footprint,
    baseHeight: 0,
    eavesHeight: 6,
    lod: 2,
    roof: { type: "flat" },
  });
  if (!built.ok) throw new Error("building");
  return built.feature;
})();

const ground = house.children.find((c) => c.feature.className === CLASS_OF.ground)?.feature;
if (ground === undefined) throw new Error("no ground");

/** The house as the tools read it, every surface a wall, as Berlin's data models bridges. */
const shell: Shell3 = {
  solid: true,
  surfaces: house.children.map(({ feature }) => ({
    objectid: feature.objectid,
    className: CLASS_OF.wall,
    lod2: feature.geometries.flatMap((g) => g.geometry.polygons),
    lod3: [],
    fillings: [],
  })),
};

function classify(classes: Record<string, string>, surfaces = shell.surfaces) {
  let n = 0;
  const input: SurfaceClassesInput = {
    objectid: house.objectid,
    className: house.className,
    shell: { ...shell, surfaces },
    classes: new Map(Object.entries(classes)),
    newId: () => `new-${++n}`,
  };
  return classifySurfaces(input);
}

const withGround = (patch: Partial<Shell3["surfaces"][number]>) =>
  shell.surfaces.map((s) => (s.objectid === ground.objectid ? { ...s, ...patch } : s));

describe("classifySurfaces", () => {
  it("replaces the surface with a new one of the new class that takes its polygons", () => {
    const result = classify({ [ground.objectid]: CLASS_OF.ground });
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    const ids = result.feature.children.map((c) => c.feature.objectid);
    expect(ids).not.toContain(ground.objectid);
    const added = result.feature.children.find((c) => c.feature.className === CLASS_OF.ground);
    const polygons = (feature: NewFeature | undefined) =>
      feature?.geometries.flatMap((g) => g.geometry.polygons.map((p) => p.exterior));
    expect(polygons(added?.feature)).toEqual(polygons(ground));
    expect(added?.feature.objectid).toMatch(/^new-/);
  });

  it("keeps the other surfaces with their class and polygons, and closes the solid over them", () => {
    const result = classify({ [ground.objectid]: CLASS_OF.ground });
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    const kept = result.feature.children.filter((c) => c.feature.className === CLASS_OF.wall);
    expect(kept.map((c) => c.feature.objectid)).toEqual(
      shell.surfaces.flatMap((s) => (s.objectid === ground.objectid ? [] : [s.objectid])),
    );
    const [solid] = result.feature.geometries;
    expect(solid?.geometry.type).toBe("Solid");
    expect(solid?.geometry.polygons).toEqual(
      result.feature.children.flatMap((c) =>
        c.feature.geometries.flatMap((g) => g.geometry.polygons),
      ),
    );
    const shellCheck = analyseShell(solid?.geometry.polygons ?? []);
    expect(shellCheck).toMatchObject({ holeEdges: 0, nonManifoldEdges: 0, flipped: [] });
  });

  it("refuses a surface the feature does not have", () => {
    expect(classify({ elsewhere: CLASS_OF.ground })).toMatchObject({
      ok: false,
      problems: [{ objectid: "elsewhere", message: "It is not a boundary surface of house." }],
    });
  });

  it("refuses a class the tool does not give", () => {
    expect(classify({ [ground.objectid]: "con:WindowSurface" })).toMatchObject({
      ok: false,
      problems: [{ message: expect.stringContaining("is not a class this tool gives") }],
    });
  });

  it("refuses the class the surface already has", () => {
    expect(classify({ [ground.objectid]: CLASS_OF.wall })).toMatchObject({
      ok: false,
      problems: [{ message: "It is already a con:WallSurface." }],
    });
  });

  it("refuses a surface with openings, which the new surface would not carry", () => {
    const fillings = [{ objectid: "door", className: "con:DoorSurface", polygons: [] }];
    expect(
      classify({ [ground.objectid]: CLASS_OF.ground }, withGround({ fillings })),
    ).toMatchObject({ ok: false, problems: [{ message: expect.stringContaining("openings") }] });
  });

  it("refuses a surface with attributes, a texture or references", () => {
    const recorded = withGround({ recorded: true });
    expect(classify({ [ground.objectid]: CLASS_OF.ground }, recorded)).toMatchObject({
      ok: false,
      problems: [{ message: expect.stringContaining("attributes, a texture or references") }],
    });
  });

  it("asks for a surface when none is given", () => {
    expect(classify({})).toMatchObject({
      ok: false,
      problems: [{ message: "Choose a surface and its new class." }],
    });
  });
});
