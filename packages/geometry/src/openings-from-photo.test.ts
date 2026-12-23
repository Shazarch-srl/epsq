import { describe, expect, it } from "vitest";
import type { Vec2 } from "./footprint.ts";
import type { MatchedPoint } from "./image-map.ts";
import { openingsFromPhoto, type PhotoOpening, wallPhotoMap } from "./openings-from-photo.ts";

/**
 * The Berlin case's gable end (cases/berlin-mitte/survey-2026): its corners on the wall, in
 * metres from its left end at the base, and where the survey's photo, rendered through a known
 * camera from low and to the right, shows them, in pixels.
 */
const WIDTH = 7.304;
const gable: MatchedPoint[] = [
  { plane: [0, 0], image: [196, 1639] },
  { plane: [WIDTH, 0], image: [960, 1648] },
  { plane: [WIDTH, 20.326], image: [781, 304] },
  { plane: [WIDTH / 2, 29.22], image: [587, 75] },
  { plane: [0, 20.326], image: [392, 332] },
];
const door: PhotoOpening = {
  kind: "door",
  corners: [
    [347, 1641],
    [470, 1642],
    [483, 1368],
    [372, 1369],
  ],
};
const window: PhotoOpening = {
  kind: "window",
  corners: [
    [383, 1252],
    [488, 1251],
    [496, 1095],
    [398, 1097],
  ],
};

/** A photo taken square on: 100 px a metre, the wall's left end at the base at (100, 1000). */
const square: MatchedPoint[] = (
  [
    [0, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ] as Vec2[]
).map(([u, v]) => ({ plane: [u, v], image: [100 + 100 * u, 1000 - 100 * v] }));
const seen = (corners: Vec2[]): Vec2[] => corners.map(([u, v]) => [100 + 100 * u, 1000 - 100 * v]);

describe("openingsFromPhoto", () => {
  it("places the survey's door and window on the gable end, rectifying a photo at an angle", () => {
    expect(openingsFromPhoto({ points: gable, openings: [door, window] })).toEqual({
      ok: true,
      openings: [
        { kind: "door", offset: 1.5, sill: 0, width: 1.2, height: 2.4 },
        { kind: "window", offset: 1.5, sill: 3.6, width: 1.2, height: 1.8 },
      ],
    });
  });

  it("stands an opening on the base when its bottom is seen within 10 cm of it", () => {
    const corners: Vec2[] = [
      [1, 0.06],
      [2, 0.06],
      [2, 2.2],
      [1, 2.2],
    ];
    const placed = openingsFromPhoto({
      points: square,
      openings: [{ kind: "door", corners: seen(corners) }],
    });
    expect(placed).toEqual({
      ok: true,
      openings: [{ kind: "door", offset: 1, sill: 0, width: 1, height: 2.2 }],
    });
  });

  it("refuses fewer than four matched points, which cannot rectify the photo", () => {
    expect(openingsFromPhoto({ points: gable.slice(0, 3), openings: [door] })).toEqual({
      ok: false,
      problem: "Match at least four points of the wall in the photo, such as its corners.",
    });
  });

  it("refuses points that disagree, rather than place openings badly", () => {
    const misread = gable.map((p, i) => (i === 4 ? { ...p, image: [402, 258] as Vec2 } : p));
    const placed = openingsFromPhoto({ points: misread, openings: [door] });
    expect(placed.ok ? "" : placed.problem).toMatch(
      /^The matched points disagree by up to 0\.\d\d m on the wall \(point \d\): check/,
    );
  });

  it("refuses an opening not given by its four corners", () => {
    const three: PhotoOpening = { kind: "window", corners: window.corners.slice(0, 3) };
    expect(openingsFromPhoto({ points: gable, openings: [door, three] })).toEqual({
      ok: false,
      problem: "Opening 2: give its four corners in the photo.",
    });
  });
});

describe("wallPhotoMap", () => {
  it("refuses points in a line, which place no photo", () => {
    const line = [0, 1, 2, 3].map((x) => ({ plane: [x, 0] as Vec2, image: [100 * x, 0] as Vec2 }));
    expect(wallPhotoMap(line)).toMatchObject({
      ok: false,
      problem: expect.stringMatching(/in a line/),
    });
  });
});
