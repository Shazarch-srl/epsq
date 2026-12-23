/** Textures a model lays on a wall or takes off it, as the editor's texture tool writes them. */
import type { StoredTexture } from "@epsq/core";
import type { FacadeImage } from "@epsq/db";
import type { Shell3, Vec2, Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { encodeImage, readJpeg } from "../../images.ts";
import type { Photo } from "../photos.ts";
import { proposedOperations } from "./catalogue.ts";
import type { ProposalDeps } from "./kind.ts";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [STRAIGHT, ANGLED, SCAN] = [id(1), id(2), id(3)];
const THEME = "Facade photos";

/** A point of the wall W1 of B1, 10 × 6 m and facing south, in the database CRS. */
const onWall = ([u, v]: Vec2): Vec3 => [390000 + u, 5820000, 34 + v];
const CORNERS: Vec2[] = [
  [0, 0],
  [10, 0],
  [10, 6],
  [0, 6],
];
const shell: Shell3 = {
  solid: true,
  surfaces: [
    {
      objectid: "W1",
      className: "con:WallSurface",
      lod2: [{ exterior: [...CORNERS, CORNERS[0] as Vec2].map(onWall), interiors: [] }],
      lod3: [],
      fillings: [],
    },
  ],
};

/** Where a 200 × 120 px photo shows the corners: the wall's right end further off by `slant`. */
const seen = (slant: number): Vec2[] => [
  [0, 120],
  [200, 120 - slant],
  [200, slant],
  [0, 0],
];
/** The photo: the wall's left half red, its right half blue, whatever the slant. */
const bytes = encodeImage(
  {
    width: 200,
    height: 120,
    data: new Uint8ClampedArray(
      Array.from({ length: 200 * 120 }, (_, i) =>
        i % 200 < 100 ? [255, 0, 0, 255] : [0, 0, 255, 255],
      ).flat(),
    ),
  },
  true,
).bytes;

const image = (key: string, name: string, slant: number, type = "image/jpeg"): FacadeImage => ({
  id: key,
  name,
  source: { id: `source of ${name}`, kind: "survey", title: name },
  surface: "W1",
  mediaType: type,
  width: 200,
  height: 120,
  points: seen(slant).map((p, i) => ({ image: [p[0], p[1]], at: onWall(CORNERS[i] as Vec2) })),
  addedBy: "Ada",
  addedAt: "2026-12-23T10:00:00.000Z",
});
const images = [
  image(STRAIGHT, "south", 0),
  image(ANGLED, "street", 20),
  image(SCAN, "scan", 20, "image/png"),
];

const photo: Photo = {
  name: "corner.jpg",
  width: 200,
  height: 120,
  image: { mediaType: "image/jpeg", data: Buffer.from(bytes).toString("base64") },
};
const matched = (slant: number) => ({
  number: 1,
  points: seen(slant).map((p, i) => ({ wall: CORNERS[i], image: p })),
});

const asked = (
  item: object,
  has: {
    stored?: StoredTexture[];
    drafted?: ProposalDeps["drafted"];
    photos?: readonly Photo[];
  } = {},
) =>
  proposedOperations({ textures: [{ objectid: "B1", wall: "W1", theme: THEME, ...item }] }, {
    drafted: has.drafted ?? [],
    photos: has.photos ?? [],
    current: async (objectid: string) =>
      objectid === "B1" ? { id: 7, className: "bldg:Building" } : undefined,
    shell: async () => shell,
    store: { texturesOf: async () => has.stored ?? [], transform: async (p: Vec3[]) => p },
    facades: {
      facadeImages: async (wall: string) => images.filter((i) => i.surface === wall),
      facadeImage: async () => ({ mediaType: "image/jpeg", bytes }),
    },
  } as unknown as ProposalDeps);

const stored: StoredTexture[] = [
  { top: "B1", surface: "W1", property: "core:lod2MultiSurface", theme: THEME },
];
const params = { objectid: "W1", theme: THEME };

describe("textures", () => {
  it("lays a straight image of the wall as it is, whose source the draft cites", async () => {
    expect(await asked({ image: STRAIGHT })).toEqual({
      ok: true,
      value: [
        {
          name: "texture-surface",
          params: { ...params, image: STRAIGHT },
          source: "source of south",
        },
      ],
    });
  });

  it("straightens a photo given with the request over the wall, to keep and lay", async () => {
    const made = await asked({ photo: matched(20) }, { photos: [photo] });
    if (!made.ok) throw new Error(made.error);
    const [operation] = made.value;
    const straight = operation?.straight;
    if (straight === undefined) throw new Error("nothing straightened");
    expect(operation).toMatchObject({
      name: "texture-surface",
      params: { ...params, image: straight.id },
    });
    expect(straight).toMatchObject({ wall: "W1", from: { photo: { name: "corner.jpg" } } });
    // Its top left and bottom right corners are the wall's.
    const { width, height } = straight;
    expect(straight.points[0]).toEqual({ image: [0, 0], at: onWall([0, 6]) });
    expect(straight.points[3]).toEqual({ image: [width, height], at: onWall([10, 0]) });
    expect(width / height).toBeCloseTo(10 / 6, 1);
    // The wall's middle is where its diagonals cross in the photo, at column 120: blue. Merely
    // stretched, the photo would have its own middle there, where red ends.
    expect(straight.image.mediaType).toBe("image/jpeg");
    const read = readJpeg(straight.image.bytes);
    if (!read.ok) throw new Error(read.error);
    const before = (Math.floor(height / 2) * width + Math.floor(width * 0.46)) * 4;
    expect(read.value.data[before]).toBeLessThan(100);
  });

  it("straightens a photo the wall already has", async () => {
    const made = await asked({ image: ANGLED });
    expect(made.ok && made.value[0]?.straight).toMatchObject({
      wall: "W1",
      from: { id: ANGLED },
    });
  });

  it("takes the theme's texture off the wall", async () => {
    expect(await asked({ remove: true }, { stored })).toEqual({
      ok: true,
      value: [{ name: "texture-surface", params }],
    });
  });

  it("drops a texture only the draft laid", async () => {
    const drafted = [{ name: "texture-surface", params: { ...params, image: STRAIGHT } }];
    expect(await asked({ remove: true }, { drafted })).toEqual({
      ok: true,
      value: [{ name: "revert-texture", params }],
    });
  });

  it("says why it cannot lay a texture or take one off", async () => {
    const refusal = async (item: object, has = {}) => {
      const made = await asked(item, has);
      return made.ok ? undefined : made.error.replace("textures[0]: ", "");
    };
    const one = "Give one of photo, image or remove: true.";
    expect(await refusal({})).toBe(one);
    expect(await refusal({ image: STRAIGHT, remove: true })).toBe(one);
    expect(await refusal({ image: id(9) })).toMatch(/^W1 has no image/);
    expect(await refusal({ wall: "W9", image: STRAIGHT })).toMatch(/^B1 has no wall W9/);
    expect(await refusal({ objectid: "B9", image: STRAIGHT })).toBe(
      "There is no current building or part B9.",
    );
    expect(await refusal({ remove: true })).toBe(`W1 has no texture in the theme ${THEME}.`);
    expect(await refusal({ theme: "Winter", remove: true }, { stored })).toBe(
      `W1 has no texture in the theme Winter; it has one in ${THEME}.`,
    );
    // Through MCP no photo comes with the request.
    const { number: _, ...unnumbered } = matched(20);
    expect(await refusal({ photo: unnumbered })).toMatch(/^No photo came with the request/);
  });

  it("says which photo it cannot straighten, and who can", async () => {
    const refusal = async (item: object, given: Photo = photo) => {
      const made = await asked(item, { photos: [given] });
      return made.ok ? undefined : made.error.replace("textures[0]: ", "");
    };
    expect(await refusal({ image: SCAN })).toMatch(
      /^scan cannot be straightened here: it is not a JPEG\. The person can do it/,
    );
    expect(await refusal({ photo: matched(20) }, { ...photo, width: 400 })).toMatch(
      /it is not 400 × 120 px, as it says/,
    );
    const broken = { mediaType: "image/jpeg", data: "AAAA" } as const;
    expect(await refusal({ photo: matched(20) }, { ...photo, image: broken })).toMatch(
      /its JPEG cannot be read/,
    );
    const three = { number: 1, points: matched(20).points.slice(0, 3) };
    expect(await refusal({ photo: three })).toMatch(/^photo: Match at least four points/);
  });
});
