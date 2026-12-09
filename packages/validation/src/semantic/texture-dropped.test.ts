import type { NewFeature, StoredTexture } from "@epsq/core";
import { buildBuilding, fitTextureMap, type Roof, toFootprint } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { textureDropped } from "./texture-dropped.ts";

const THEME = "Facade photos";

/** A 12 × 8 m building whose first wall, south, lies in y = `south`. */
function building(south: number, roof: Roof = { type: "flat" }): NewFeature {
  const footprint = toFootprint([
    [0, south],
    [12, south],
    [12, 8],
    [0, 8],
  ]);
  if (!footprint.ok) throw new Error("bad footprint");
  const built = buildBuilding({
    objectid: "b",
    footprint: footprint.footprint,
    baseHeight: 0,
    eavesHeight: 6,
    lod: 2,
    roof,
  });
  if (!built.ok) throw new Error("bad building");
  return built.feature;
}

/** The south wall's photo, rectified: s along it, t up it, over its 12 × 6 m. */
const map = fitTextureMap([
  { at: [0, 0, 6], st: [0, 1] },
  { at: [12, 0, 6], st: [1, 1] },
  { at: [0, 0, 0], st: [0, 0] },
  { at: [12, 0, 0], st: [1, 0] },
]);
if (map === undefined) throw new Error("the wall's corners fit an affine map");
/** The same texture, its coordinates following no plane: an atlas, say. */
const unmapped: StoredTexture = {
  top: "b",
  surface: "b-wall-1",
  property: "core:lod2MultiSurface",
  theme: THEME,
};
const stored: StoredTexture = { ...unmapped, map };

const check = (tree: NewFeature, textures = [stored], top = "b", laid = []) =>
  textureDropped.check({ trees: [{ tree, top }], stored: textures, laid }, {});

describe("textureDropped", () => {
  it("lets a new shape in the image's plane keep the texture", () => {
    expect(check(building(0, { type: "hip", ridgeHeight: 9 }))).toEqual([]);
  });

  it("reports a wall moved off the image's plane", () => {
    const [finding] = check(building(-1));
    expect(finding?.objectid).toBe("b-wall-1");
    expect(finding?.details).toEqual({ theme: THEME });
    expect(finding?.message).toContain("leaves the image's plane");
  });

  it("reports a texture whose coordinates follow no plane, even in the same plane", () => {
    const [finding] = check(building(0, { type: "hip", ridgeHeight: 9 }), [unmapped]);
    expect(finding?.message).toContain("do not follow the surface's plane");
  });

  it("reports a wall carried into a feature without that texture, as a merge does", () => {
    const [finding] = check(building(0), [stored], "other");
    expect(finding?.message).toContain("other has no texture");
  });

  it("says nothing when the change set lays or takes off the texture itself", () => {
    expect(
      textureDropped.check(
        {
          trees: [{ tree: building(-1), top: "b" }],
          stored: [stored],
          laid: [{ objectid: "b-wall-1", theme: THEME }],
        },
        {},
      ),
    ).toEqual([]);
  });

  it("says nothing of a wall whose geometry the tree leaves alone, so the commit copies it", () => {
    const moved = building(-1);
    const untouched: NewFeature = {
      ...moved,
      children: moved.children.map((c) =>
        c.feature.objectid === "b-wall-1" ? { ...c, feature: { ...c.feature, geometries: [] } } : c,
      ),
    };
    expect(check(untouched)).toEqual([]);
  });

  it("reports a surface once per theme, however many of its geometries lose it", () => {
    const twice = [stored, { ...stored, property: "core:lod2MultiSurface" }];
    expect(check(building(-1), twice)).toHaveLength(1);
  });
});
