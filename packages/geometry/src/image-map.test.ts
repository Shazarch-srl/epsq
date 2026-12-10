import { describe, expect, it } from "vitest";
import type { Vec2 } from "./footprint.ts";
import {
  applyImageMap,
  fitImageMap,
  imageOnPlane,
  invertImageMap,
  type MatchedPoint,
  offPlane,
  onPlane,
  pickOnPlane,
  planeFrameOf,
  residuals,
} from "./image-map.ts";
import type { Vec3 } from "./planarity.ts";

const close = (actual: Vec2 | undefined, expected: Vec2) => {
  expect(actual?.[0]).toBeCloseTo(expected[0], 6);
  expect(actual?.[1]).toBeCloseTo(expected[1], 6);
};

/** A rectified facade, 100 px per metre, whose top-left pixel lies at (2, 12) on the plane. */
const rectified = ([x, y]: Vec2): Vec2 => [(x - 2) * 100, (12 - y) * 100];

/** A photo taken at an angle: a projective view of the plane. */
const photo = ([x, y]: Vec2): Vec2 => {
  const w = 0.02 * x + 0.01 * y + 1;
  return [(80 * x + 5 * y + 40) / w, (-3 * x - 90 * y + 1200) / w];
};

const matched = (map: (p: Vec2) => Vec2, plane: Vec2[]): MatchedPoint[] =>
  plane.map((p) => ({ plane: p, image: map(p) }));

describe("fitImageMap", () => {
  it("lays a rectified image from two points, rows growing downwards", () => {
    const map = fitImageMap(
      matched(rectified, [
        [2, 2],
        [10, 12],
      ]),
    );
    expect(map).toBeDefined();
    if (map === undefined) return;
    close(applyImageMap(map, [6, 7]), rectified([6, 7]));
    close(applyImageMap(map, [2, 12]), [0, 0]);
  });

  it("fits an affine map from three points", () => {
    const sheared = ([x, y]: Vec2): Vec2 => [50 * x + 10 * y + 3, -40 * y + 2 * x + 900];
    const map = fitImageMap(
      matched(sheared, [
        [0, 0],
        [8, 1],
        [3, 9],
      ]),
    );
    if (map === undefined) throw new Error("no map");
    close(applyImageMap(map, [5, 5]), sheared([5, 5]));
  });

  it("rectifies a photo taken at an angle from four or more points", () => {
    const corners: Vec2[] = [
      [0, 0],
      [12, 0],
      [12, 9],
      [0, 9],
    ];
    for (const plane of [corners, [...corners, [6, 4] as Vec2]]) {
      const map = fitImageMap(matched(photo, plane));
      if (map === undefined) throw new Error("no map");
      close(applyImageMap(map, [7, 3]), photo([7, 3]));
      const back = invertImageMap(map);
      if (back === undefined) throw new Error("no inverse");
      close(applyImageMap(back, photo([7, 3])), [7, 3]);
    }
  });

  it("gives nothing for too few, repeated or aligned points", () => {
    expect(fitImageMap(matched(rectified, [[1, 1]]))).toBeUndefined();
    expect(
      fitImageMap([
        { plane: [1, 1], image: [0, 0] },
        { plane: [1, 1], image: [5, 5] },
      ]),
    ).toBeUndefined();
    expect(
      fitImageMap(
        matched(rectified, [
          [0, 0],
          [1, 1],
          [2, 2],
        ]),
      ),
    ).toBeUndefined();
    expect(
      fitImageMap(
        matched(photo, [
          [0, 0],
          [1, 1],
          [2, 2],
          [3, 3],
        ]),
      ),
    ).toBeUndefined();
  });
});

describe("planeFrameOf", () => {
  // A wall facing south (−y), 10 m wide and 6 m high, in a frame where z is up.
  const wall: Vec3[] = [
    [0, 0, 0],
    [10, 0, 0],
    [10, 0, 6],
    [0, 0, 6],
  ];

  it("runs x along the wall, y up it, and faces the side it is seen from", () => {
    const frame = planeFrameOf(wall, [0, -1, 0], [0, 0, 1]);
    expect(frame?.normal.map((c) => c + 0)).toEqual([0, -1, 0]);
    expect(frame?.y.map((c) => c + 0)).toEqual([0, 0, 1]);
    expect(frame?.x[0]).toBeCloseTo(1, 9);
    if (frame === undefined) return;
    close(onPlane(frame, [4, 0.5, 3]), [4, 3]);
    expect(offPlane(frame, [4, 3]).map((c) => c + 0)).toEqual([4, 0, 3]);
    // Seen from the north, x runs the other way: the image is not mirrored from there either.
    expect(planeFrameOf(wall, [0, 1, 0], [0, 0, 1])?.x[0]).toBeCloseTo(-1, 9);
  });

  it("runs x east on a flat roof, and refuses corners off one plane", () => {
    const roof: Vec3[] = [
      [0, 0, 5],
      [8, 0, 5],
      [8, 6, 5],
    ];
    const flat = planeFrameOf(roof, [0, 0, 1], [0, 0, 1]);
    expect(flat?.normal.map((c) => c + 0)).toEqual([0, 0, 1]);
    expect(Math.abs(flat?.x[0] ?? 0) + Math.abs(flat?.x[1] ?? 0)).toBeCloseTo(1, 9);
    expect(planeFrameOf([...wall, [5, 2, 3]], [0, -1, 0], [0, 0, 1])).toBeUndefined();
    expect(planeFrameOf(wall.slice(0, 2), [0, -1, 0], [0, 0, 1])).toBeUndefined();
  });
});

describe("pickOnPlane", () => {
  // The same south-facing wall; the camera stands 20 m south of it, 2 m up.
  const frame = planeFrameOf(
    [
      [0, 0, 0],
      [10, 0, 0],
      [10, 0, 6],
      [0, 0, 6],
    ],
    [0, -1, 0],
    [0, 0, 1],
  );
  if (frame === undefined) throw new Error("the wall is planar");
  const sight = (to: Vec3) => ({ origin: [5, -20, 2] as Vec3, direction: to });

  it("keeps a picked point on the plane, such as a corner snapped to", () => {
    expect(pickOnPlane(frame, sight([0, 1, 0]), [10, 0.01, 6])).toEqual([10, 0.01, 6]);
  });

  it("takes where the line of sight meets the plane when the click lands off it", () => {
    // On the ground 3 m in front of the wall, or on nothing past its edge.
    const below = pickOnPlane(frame, sight([0, 17, -2]), [5, -3, 0]);
    expect(below?.map((c) => Math.round(c * 1e6) / 1e6)).toEqual([5, 0, -0.352941]);
    expect(pickOnPlane(frame, sight([5.5, 20, 4.5]), undefined)).toEqual([10.5, 0, 6.5]);
  });

  it("finds nothing along the plane or behind the camera", () => {
    expect(pickOnPlane(frame, sight([1, 0, 0]), undefined)).toBeUndefined();
    expect(pickOnPlane(frame, sight([0, -1, 0]), undefined)).toBeUndefined();
  });
});

describe("imageOnPlane and residuals", () => {
  it("lays the image's grid where the map puts it, v up", () => {
    const points = matched(rectified, [
      [2, 2],
      [10, 12],
    ]);
    const map = fitImageMap(points);
    if (map === undefined) throw new Error("no map");
    const grid = imageOnPlane(map, 800, 1000, 4);
    expect(grid?.plane).toHaveLength(25);
    close(grid?.plane[0], [2, 12]);
    close(grid?.plane[24], [10, 2]);
    expect(grid?.uvs.slice(0, 2)).toEqual([0, 1]);
    expect(grid?.indices).toHaveLength(4 * 4 * 6);
    for (const r of residuals(map, points)) expect(r).toBeCloseTo(0, 6);
  });

  it("says how far a point is from the fit, and refuses an image across the horizon", () => {
    const points = matched(photo, [
      [0, 0],
      [10, 0],
      [10, 8],
      [0, 8],
    ]);
    const map = fitImageMap([...points, { plane: [5, 4], image: photo([5, 4.5]) }]);
    if (map === undefined) throw new Error("no map");
    const off = residuals(map, [{ plane: [5, 4], image: photo([5, 4.5]) }]);
    expect(off[0]).toBeGreaterThan(0.05);
    // Pixels from far outside the photo map back beyond the plane's horizon.
    const exact = fitImageMap(points);
    if (exact === undefined) throw new Error("no map");
    expect(imageOnPlane(exact, 1e6, 1e6, 4)).toBeUndefined();
  });
});
