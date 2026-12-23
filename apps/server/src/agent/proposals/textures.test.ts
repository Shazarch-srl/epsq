/** Textures a model lays on a wall or takes off it, as the editor's texture tool writes them. */
import type { StoredTexture } from "@epsq/core";
import type { FacadeImage } from "@epsq/db";
import type { Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { proposedOperations } from "./catalogue.ts";
import type { ProposalDeps } from "./kind.ts";

const STRAIGHT = "00000000-0000-4000-8000-000000000001";
const ANGLED = "00000000-0000-4000-8000-000000000002";
const THEME = "Facade photos";

/** An image of the 10 × 6 m wall W1, its right side `slant` px shorter at top and bottom. */
function image(id: string, name: string, slant: number): FacadeImage {
  const at = (u: number, v: number): Vec3 => [390000 + u, 5820000, 34 + v];
  return {
    id,
    name,
    source: { id: `source of ${name}`, kind: "survey", title: name },
    surface: "W1",
    mediaType: "image/jpeg",
    width: 1000,
    height: 600,
    points: [
      { image: [0, 600], at: at(0, 0) },
      { image: [1000, 600 - slant], at: at(10, 0) },
      { image: [1000, slant], at: at(10, 6) },
      { image: [0, 0], at: at(0, 6) },
    ],
    addedBy: "Ada",
    addedAt: "2026-12-23T10:00:00.000Z",
  };
}
const images = [image(STRAIGHT, "south", 0), image(ANGLED, "street", 80)];

const asked = (
  item: object,
  has: { stored?: StoredTexture[]; drafted?: ProposalDeps["drafted"] } = {},
) =>
  proposedOperations({ textures: [item] }, {
    drafted: has.drafted ?? [],
    current: async (objectid: string) =>
      objectid === "W1" ? { id: 7, className: "con:WallSurface" } : undefined,
    store: { texturesOf: async () => has.stored ?? [] },
    facades: { facadeImages: async (wall: string) => images.filter((i) => i.surface === wall) },
  } as unknown as ProposalDeps);

const stored: StoredTexture[] = [
  { top: "B1", surface: "W1", property: "core:lod2MultiSurface", theme: THEME },
];

describe("textures", () => {
  it("lays a straight image of the wall, whose source the draft cites", async () => {
    expect(await asked({ wall: "W1", theme: THEME, image: STRAIGHT })).toEqual({
      ok: true,
      value: [
        {
          name: "texture-surface",
          params: { objectid: "W1", theme: THEME, image: STRAIGHT },
          source: "source of south",
        },
      ],
    });
  });

  it("takes the theme's texture off the wall", async () => {
    expect(await asked({ wall: "W1", theme: THEME, remove: true }, { stored })).toEqual({
      ok: true,
      value: [{ name: "texture-surface", params: { objectid: "W1", theme: THEME } }],
    });
  });

  it("drops a texture only the draft laid", async () => {
    const params = { objectid: "W1", theme: THEME, image: STRAIGHT };
    const drafted = [{ name: "texture-surface", params }];
    expect(await asked({ wall: "W1", theme: THEME, remove: true }, { drafted })).toEqual({
      ok: true,
      value: [{ name: "revert-texture", params: { objectid: "W1", theme: THEME } }],
    });
  });

  it("says why it cannot lay a texture or take one off", async () => {
    const refusal = async (item: object, has = {}) => {
      const made = await asked({ wall: "W1", theme: THEME, ...item }, has);
      return made.ok ? undefined : made.error;
    };
    expect(await refusal({ image: ANGLED })).toMatch(
      /^textures\[0\]: street is a photo still to be straightened onto the wall/,
    );
    expect(await refusal({ image: "other" })).toBe(
      "textures[0]: image must be the id of a facade image.",
    );
    expect(await refusal({ image: STRAIGHT.replace("1", "9") })).toMatch(/has no image/);
    expect(await refusal({ wall: "W9", image: STRAIGHT })).toBe(
      "textures[0]: There is no current surface W9.",
    );
    expect(await refusal({})).toBe("textures[0]: Give either the image to lay or remove: true.");
    expect(await refusal({ image: STRAIGHT, remove: true })).toBe(
      "textures[0]: Give either the image to lay or remove: true.",
    );
    expect(await refusal({ remove: true })).toBe(
      `textures[0]: W1 has no texture in the theme ${THEME}.`,
    );
    expect(await refusal({ theme: "Winter", remove: true }, { stored })).toBe(
      `textures[0]: W1 has no texture in the theme Winter; it has one in ${THEME}.`,
    );
  });
});
