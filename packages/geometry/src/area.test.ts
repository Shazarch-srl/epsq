import { describe, expect, it } from "vitest";
import { AREA_CLASSES, areaProperty, buildArea } from "./area.ts";
import { toFootprint } from "./footprint.ts";
import { newellNormal } from "./planarity.ts";

const outline = (() => {
  const checked = toFootprint([
    [0, 0],
    [0, 20],
    [30, 20],
    [30, 0],
  ]);
  if (!checked.ok) throw new Error("test outline is valid");
  return checked.footprint;
})();

describe("buildArea", () => {
  it("makes one flat, closed, up-facing polygon under the LoD's multi-surface", () => {
    const made = buildArea({
      objectid: "a1",
      className: "luse:LandUse",
      outline,
      height: 34.5,
      lod: 1,
    });
    if (!made.ok) throw new Error(made.problem);
    const [geometry] = made.feature.geometries;
    expect(made.feature.className).toBe("luse:LandUse");
    expect(geometry?.property).toBe("core:lod1MultiSurface");
    expect(geometry?.lod).toBe("1");
    const ring = geometry?.geometry.polygons[0]?.exterior ?? [];
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual(ring.at(-1));
    expect(ring.every((p) => p[2] === 34.5)).toBe(true);
    expect(newellNormal(ring)[2]).toBeGreaterThan(0);
  });

  it("names the geometry property by LoD", () => {
    expect(areaProperty(3)).toBe("core:lod3MultiSurface");
  });

  it.each(AREA_CLASSES)("makes a %s at LoD 0, the shape spaces have on the ground", (className) => {
    const made = buildArea({ objectid: "a2", className, outline, height: 0, lod: 0 });
    if (!made.ok) throw new Error(made.problem);
    expect(made.feature.className).toBe(className);
    expect(made.feature.geometries[0]).toMatchObject({
      property: "core:lod0MultiSurface",
      lod: "0",
    });
  });

  it("refuses a height that is not a number", () => {
    const made = buildArea({
      objectid: "a1",
      className: "luse:LandUse",
      outline,
      height: Number.NaN,
      lod: 2,
    });
    expect(made).toEqual({ ok: false, problem: "Enter the height in metres." });
  });
});
