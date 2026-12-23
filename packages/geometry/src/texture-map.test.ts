import { describe, expect, it } from "vitest";
import type { Vec2 } from "./footprint.ts";
import { fitImageMap, type PlaneFrame } from "./image-map.ts";
import type { Vec3 } from "./planarity.ts";
import {
  fitTextureMap,
  overlapsImage,
  rectificationOf,
  rectifiedCorners,
  rectifyPixels,
  straightenPhoto,
  textureCoordinate,
  texturedMesh,
  textureMapOfImage,
  textureMapOfPoints,
  texturePolygon,
} from "./texture-map.ts";

/** A wall facing south (−y), 10 m wide from x = 100 and 8 m tall from z = 30, at y = 50. */
const corner = (x: number, z: number): Vec3 => [100 + x, 50, 30 + z];
/** Its outline seen from the south, counter-clockwise: the normal points out, to −y. */
const wall: Vec3[] = [corner(0, 0), corner(10, 0), corner(10, 8), corner(0, 8), corner(0, 0)];
/** A photo of the whole wall: s from its left (west) end, t from its base. */
const stOf = ([x, , z]: Vec3): Vec2 => [(x - 100) / 10, (z - 30) / 8];

const close = (actual: Vec2 | undefined, expected: Vec2) => {
  expect(actual?.[0]).toBeCloseTo(expected[0], 6);
  expect(actual?.[1]).toBeCloseTo(expected[1], 6);
};

describe("fitTextureMap", () => {
  it("finds the affine map a textured ring follows", () => {
    const map = fitTextureMap(wall.map((at) => ({ at, st: stOf(at) })));
    expect(map).toBeDefined();
    if (map === undefined) return;
    close(textureCoordinate(map, corner(5, 4)), [0.5, 0.5]);
    // Seen unmirrored from outside the wall.
    expect(map.normal[1]).toBeCloseTo(-1, 6);
  });

  it("refuses coordinates that are not affine in the plane, as in a texture atlas", () => {
    const points = wall.map((at, i) => ({ at, st: i === 2 ? ([0.7, 0.9] as Vec2) : stOf(at) }));
    expect(fitTextureMap(points)).toBeUndefined();
  });

  it("refuses points on a line, which do not span a plane", () => {
    const line = [corner(0, 0), corner(5, 0), corner(10, 0)];
    expect(fitTextureMap(line.map((at) => ({ at, st: stOf(at) })))).toBeUndefined();
  });
});

describe("texturePolygon", () => {
  const map = fitTextureMap(wall.map((at) => ({ at, st: stOf(at) })));
  if (map === undefined) throw new Error("the wall's texture does not fit");

  it("maps a ring made later in the same plane, holes included", () => {
    const window = [corner(2, 2), corner(2, 4), corner(4, 4), corner(4, 2), corner(2, 2)];
    const coordinates = texturePolygon(map, [wall, window]);
    close(coordinates?.[1]?.[0], [0.2, 0.25]);
    expect(coordinates?.[1]).toHaveLength(5);
  });

  it("leaves out a polygon off the plane", () => {
    const behind = wall.map(([x, y, z]): Vec3 => [x, y + 0.3, z]);
    expect(texturePolygon(map, [behind])).toBeUndefined();
  });

  it("leaves out a polygon facing away, which would show the photo mirrored", () => {
    expect(texturePolygon(map, [[...wall].reverse()])).toBeUndefined();
  });

  it("tells a polygon in the image from one beside it", () => {
    const beside = [corner(11, 0), corner(15, 0), corner(15, 8), corner(11, 8), corner(11, 0)];
    expect(overlapsImage(texturePolygon(map, [wall]) ?? [])).toBe(true);
    expect(overlapsImage(texturePolygon(map, [beside]) ?? [])).toBe(false);
  });
});

/** The wall's plane seen from the south: x east along it, y up it. */
const frame: PlaneFrame = { origin: corner(0, 0), x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] };

describe("textureMapOfImage", () => {
  it("maps a rectified image as its points lay it", () => {
    // 100 px per metre, the image's top-left pixel at the wall's top-left corner.
    const image = fitImageMap([
      { plane: [0, 8], image: [0, 0] },
      { plane: [10, 0], image: [1000, 800] },
    ]);
    if (image === undefined) throw new Error("the image does not fit");
    const map = textureMapOfImage(frame, image, { width: 1000, height: 800 });
    close(map === undefined ? undefined : textureCoordinate(map, corner(10, 8)), [1, 1]);
    close(map === undefined ? undefined : textureCoordinate(map, corner(0, 0)), [0, 0]);
  });

  it("refuses a photo laid by a homography, which must be rectified first", () => {
    const photo = fitImageMap([
      { plane: [0, 0], image: [0, 800] },
      { plane: [10, 0], image: [1000, 700] },
      { plane: [10, 8], image: [1000, 100] },
      { plane: [0, 8], image: [0, 0] },
    ]);
    if (photo === undefined) throw new Error("the photo does not fit");
    expect(textureMapOfImage(frame, photo, { width: 1000, height: 800 })).toBeUndefined();
  });
});

describe("textureMapOfPoints", () => {
  const size = { width: 1000, height: 800 };

  it("maps an image whose points lay it straight", () => {
    const map = textureMapOfPoints({
      ...size,
      points: [
        { image: [0, 0], at: corner(0, 8) },
        { image: [1000, 0], at: corner(10, 8) },
        { image: [0, 800], at: corner(0, 0) },
        { image: [1000, 800], at: corner(10, 0) },
      ],
    });
    close(map === undefined ? undefined : textureCoordinate(map, corner(5, 4)), [0.5, 0.5]);
  });

  it("finds none for a photo taken at an angle", () => {
    const points = [
      { image: [0, 0], at: corner(0, 8) },
      { image: [1000, 100], at: corner(10, 8) },
      { image: [0, 800], at: corner(0, 0) },
      { image: [1000, 700], at: corner(10, 0) },
    ] as const;
    expect(textureMapOfPoints({ ...size, points })).toBeUndefined();
  });
});

describe("straightenPhoto", () => {
  const photo = { width: 4, height: 2, data: new Uint8ClampedArray(4 * 2 * 4).fill(255) };
  // One pixel per metre, the photo's top left at (0, 2) of the plane.
  const map = fitImageMap([
    { plane: [0, 2], image: [0, 0] },
    { plane: [4, 0], image: [4, 2] },
  ]);
  if (map === undefined) throw new Error("the photo does not fit");
  const outline = (width: number): Vec2[] => [
    [0, 0],
    [width, 0],
    [width, 2],
    [0, 2],
  ];

  it("covers the surface, its corners saying where the image lies", () => {
    const straight = straightenPhoto(photo, map, outline(4));
    expect(straight).toMatchObject({ opaque: true, pixels: { width: 4, height: 2 } });
    expect(straight?.corners[0]).toEqual({ image: [0, 0], plane: [0, 2] });
    expect(straight?.corners[3]).toEqual({ image: [4, 2], plane: [4, 0] });
  });

  it("is transparent where the photo does not reach the surface", () => {
    const straight = straightenPhoto(photo, map, outline(8));
    expect(straight?.opaque).toBe(false);
    expect(straight?.pixels.data.at(-1)).toBe(0);
  });

  it("finds no place on a surface without area", () => {
    expect(
      straightenPhoto(photo, map, [
        [0, 0],
        [1, 0],
        [2, 0],
      ]),
    ).toBeUndefined();
  });
});

describe("rectifyPixels", () => {
  /** A 4 × 2 photo: the left half red, the right half blue. */
  const photo = {
    width: 4,
    height: 2,
    data: Uint8ClampedArray.from(
      Array.from({ length: 8 }, (_, i) => (i % 4 < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255])).flat(),
    ),
  };
  // The photo covers 4 m × 2 m of the plane, one pixel per metre, top-left at (0, 2).
  const map = fitImageMap([
    { plane: [0, 2], image: [0, 0] },
    { plane: [4, 0], image: [4, 2] },
  ]);
  if (map === undefined) throw new Error("the photo does not fit");

  it("covers the surface at the photo's detail, at most as large as asked", () => {
    const outline: Vec2[] = [
      [0, 0],
      [4, 0],
      [4, 2],
      [0, 2],
    ];
    expect(rectificationOf(map, outline, 100)).toMatchObject({ width: 4, height: 2 });
    expect(rectificationOf(map, outline, 2)).toMatchObject({ width: 2, height: 1 });
  });

  it("resamples the photo onto the plane, transparent where it does not reach", () => {
    const box = { min: [0, 0] as Vec2, max: [8, 2] as Vec2, width: 8, height: 2 };
    const out = rectifyPixels(photo, map, box);
    expect([...out.data.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...out.data.slice(3 * 4, 4 * 4)]).toEqual([0, 0, 255, 255]);
    expect(out.data[6 * 4 + 3]).toBe(0);
  });

  it("gives the corners that lay the rectified image back on the plane", () => {
    const box = { min: [1, 2] as Vec2, max: [5, 4] as Vec2, width: 40, height: 20 };
    const laid = fitImageMap(rectifiedCorners(box));
    if (laid === undefined) throw new Error("the corners do not fit");
    const texture = textureMapOfImage(frame, laid, box);
    expect(texture).toBeDefined();
    close(texture === undefined ? undefined : textureCoordinate(texture, corner(5, 4)), [1, 1]);
  });
});

describe("texturedMesh", () => {
  it("triangulates a textured wall with a hole, one [s, t] per point", () => {
    const window = [corner(2, 2), corner(2, 4), corner(4, 4), corner(4, 2), corner(2, 2)];
    const st = [wall, window].map((ring) => ring.map(stOf));
    const mesh = texturedMesh([{ rings: [wall, window], coordinates: st }]);
    expect(mesh.points).toHaveLength(8);
    expect(mesh.uvs).toHaveLength(16);
    expect(mesh.uvs.slice(4, 6)).toEqual([1, 1]);
    // Two triangles per side of the hole: the wall less the window.
    expect(mesh.indices).toHaveLength(8 * 3);
  });

  it("leaves out a polygon without area", () => {
    const flat = [corner(0, 0), corner(5, 0), corner(10, 0), corner(0, 0)];
    expect(texturedMesh([{ rings: [flat], coordinates: [flat.map(stOf)] }]).points).toEqual([]);
  });
});
