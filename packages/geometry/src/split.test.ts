import { describe, expect, it } from "vitest";
import type { NewFeature } from "./feature-tree.ts";
import { type Footprint, toFootprint, type Vec2 } from "./footprint.ts";
import { planarityDeviation } from "./planarity.ts";
import berlin from "./roof-correction.fixture.json" with { type: "json" };
import { type ExistingSurface, type PartShape, readPart } from "./roof-correction.ts";
import { analyseShell } from "./shell.ts";
import { CLOSURE_CLASS, cutFootprint, type PartSplit, splitPart } from "./split.ts";

function footprint(points: Vec2[]): Footprint {
  const result = toFootprint(points);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.footprint;
}

function counter() {
  let n = 0;
  return () => `new-${++n}`;
}

function read(input: readonly ExistingSurface[]): PartShape {
  const result = readPart(input);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.part;
}

const children = (feature: NewFeature) =>
  feature.children.map((c) => [c.feature.objectid, c.feature.className] as const);

/** A 20 × 10 m block, 6 m high, with a wall on each side. */
function block(): ExistingSurface[] {
  const corners: Vec2[] = [
    [0, 0],
    [20, 0],
    [20, 10],
    [0, 10],
  ];
  const walls = corners.map((a, i): ExistingSurface => {
    const b = corners[(i + 1) % 4] as Vec2;
    return {
      objectid: `wall-${i}`,
      className: i === 1 ? CLOSURE_CLASS : "con:WallSurface",
      rings: [
        [
          [a[0], a[1], 0],
          [b[0], b[1], 0],
          [b[0], b[1], 6],
          [a[0], a[1], 6],
        ],
      ],
    };
  });
  return [
    {
      objectid: "ground",
      className: "con:GroundSurface",
      rings: [[...corners].reverse().map(([x, y]) => [x, y, 0] as const)],
    },
    ...walls,
    {
      objectid: "roof",
      className: "con:RoofSurface",
      rings: [corners.map(([x, y]) => [x, y, 6] as const)],
    },
  ];
}

const flat = { eavesHeight: 6, roof: { type: "flat" } } as const;

function split(input: Partial<PartSplit> & Pick<PartSplit, "part" | "cut">) {
  const result = splitPart({
    objectid: "part",
    className: "bldg:BuildingPart",
    continuing: "left",
    roofs: { left: flat, right: flat },
    newObjectid: "piece",
    newId: counter(),
    ...input,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result;
}

function expectClosed(feature: NewFeature) {
  const polygons = feature.geometries[0]?.geometry.polygons ?? [];
  const analysis = analyseShell(polygons);
  expect([analysis.holeEdges, analysis.nonManifoldEdges, analysis.components]).toEqual([0, 0, 1]);
  expect(analysis.flipped).toEqual([]);
  for (const p of polygons) expect(planarityDeviation(p)).toBeLessThan(1e-6);
}

describe("cutFootprint", () => {
  const rectangle = footprint([
    [0, 0],
    [20, 0],
    [20, 10],
    [0, 10],
  ]);

  it("cuts a footprint in two along a line across it", () => {
    const result = cutFootprint(rectangle, [
      [5, -2],
      [5, 12],
    ]);
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    expect(result.pieces.left.area).toBeCloseTo(50);
    expect(result.pieces.right.area).toBeCloseTo(150);
    expect(result.pieces.left.points).toContainEqual([0, 0]);
  });

  it("cuts through a corner and an edge", () => {
    const result = cutFootprint(rectangle, [
      [-1, -1],
      [12, 12],
    ]);
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    expect(result.pieces.left.area + result.pieces.right.area).toBeCloseTo(200);
    expect(result.pieces.left.points).toHaveLength(3);
  });

  it("refuses a cut that does not cross the outline twice", () => {
    const short = cutFootprint(rectangle, [
      [5, -2],
      [5, 5],
    ]);
    expect(short).toMatchObject({ ok: false, problems: [{ code: "cut" }] });
    const outside = cutFootprint(rectangle, [
      [-5, -2],
      [-5, 12],
    ]);
    expect(outside).toMatchObject({ ok: false, problems: [{ code: "cut" }] });
    const touching = cutFootprint(rectangle, [
      [-1, 1],
      [1, -1],
    ]);
    expect(touching).toMatchObject({ ok: false, problems: [{ code: "cut" }] });
  });

  it("refuses a cut along an edge, and one through a courtyard's footprint", () => {
    const along = cutFootprint(rectangle, [
      [-1, 0],
      [21, 0],
    ]);
    expect(along).toMatchObject({ ok: false, problems: [{ code: "cut" }] });
    const result = toFootprint(
      [
        [0, 0],
        [20, 0],
        [20, 10],
        [0, 10],
      ],
      [
        [
          [8, 4],
          [12, 4],
          [12, 6],
          [8, 6],
        ],
      ],
    );
    if (!result.ok) throw new Error();
    expect(
      cutFootprint(result.footprint, [
        [5, -2],
        [5, 12],
      ]),
    ).toMatchObject({ ok: false });
  });

  it("refuses a cut that crosses a concave outline four times", () => {
    const u = footprint([
      [0, 0],
      [30, 0],
      [30, 10],
      [20, 10],
      [20, 5],
      [10, 5],
      [10, 10],
      [0, 10],
    ]);
    const result = cutFootprint(u, [
      [-1, 8],
      [31, 8],
    ]);
    expect(result).toMatchObject({ ok: false, problems: [{ code: "cut" }] });
  });
});

describe("splitPart", () => {
  const surfaces = block();
  const part = read(surfaces);
  const cut: [Vec2, Vec2] = [
    [15, -2],
    [15, 12],
  ];

  it("keeps the part's objectid, ground and edge surfaces on the piece that continues", () => {
    // Seen from (15, -2) northwards, the left side is the 15 m piece toward x = 0.
    const { continuing } = split({ part, cut });
    expect(continuing.objectid).toBe("part");
    const ids = children(continuing).map(([id]) => id);
    expect(ids).toEqual(expect.arrayContaining(["ground", "wall-0", "wall-2", "wall-3"]));
    expect(ids).not.toContain("wall-1");
    expect(ids).not.toContain("roof");
    expect(children(continuing).filter(([, c]) => c === CLOSURE_CLASS)).toHaveLength(1);
    expectClosed(continuing);
  });

  it("ends the lower LoD on the piece that continues; the new piece has none", () => {
    const withLod1 = read(surfaces.map((s) => ({ ...s, lowerLod: "1" })));
    const { continuing, created } = split({ part: withLod1, cut });
    expect(continuing.endsBelowLod).toBe("2");
    expect(created.endsBelowLod).toBeUndefined();
    expect(split({ part, cut }).continuing.endsBelowLod).toBeUndefined();
  });

  it("gives the other piece new surfaces of the classes it was cut from", () => {
    const { created } = split({ part, cut });
    expect(created.objectid).toBe("piece");
    expect(created.className).toBe("bldg:BuildingPart");
    expect(children(created).every(([id]) => id.startsWith("new-"))).toBe(true);
    const classes = children(created)
      .map(([, c]) => c)
      .sort();
    // South and north walls, the old closure on the east, the new one on the cut.
    expect(classes).toEqual(
      [
        "con:GroundSurface",
        "con:RoofSurface",
        "con:WallSurface",
        "con:WallSurface",
        CLOSURE_CLASS,
        CLOSURE_CLASS,
      ].sort(),
    );
    expectClosed(created);
  });

  it("lets the person give the objectid to the other piece", () => {
    const { continuing, created } = split({ part, cut, continuing: "right" });
    expect(children(continuing).map(([id]) => id)).toEqual(
      expect.arrayContaining(["ground", "wall-0", "wall-1", "wall-2"]),
    );
    expect(children(continuing).map(([id]) => id)).not.toContain("wall-3");
    expect(children(created).every(([id]) => id.startsWith("new-"))).toBe(true);
  });

  it("builds each piece with its own roof", () => {
    const { continuing, created } = split({
      part,
      cut,
      roofs: {
        left: { eavesHeight: 6, roof: { type: "gable", ridgeHeight: 9 } },
        right: { eavesHeight: 4, roof: { type: "flat" } },
      },
    });
    expectClosed(continuing);
    expectClosed(created);
    const top = (f: NewFeature) =>
      Math.max(
        ...(f.geometries[0]?.geometry.polygons ?? []).flatMap((p) => p.exterior.map((q) => q[2])),
      );
    expect(top(continuing)).toBeCloseTo(9);
    expect(top(created)).toBeCloseTo(4);
  });

  it("says why a split cannot be made", () => {
    const outside = splitPart({
      objectid: "part",
      className: "bldg:BuildingPart",
      part,
      cut: [
        [25, -2],
        [25, 12],
      ],
      continuing: "left",
      roofs: { left: flat, right: flat },
      newObjectid: "piece",
      newId: counter(),
    });
    expect(outside).toMatchObject({ ok: false, problems: [{ code: "cut" }] });
    const low = splitPart({
      objectid: "part",
      className: "bldg:BuildingPart",
      part,
      cut,
      continuing: "left",
      roofs: { left: flat, right: { eavesHeight: 4, roof: { type: "gable", ridgeHeight: 3 } } },
      newObjectid: "piece",
      newId: counter(),
    });
    expect(low).toMatchObject({ ok: false, problems: [{ code: "ridge-below-eaves" }] });
  });

  it("splits Berlin's stepped part, keeping the closures toward its neighbours", () => {
    const berlinPart = read(berlin as unknown as ExistingSurface[]);
    const { continuing, created } = split({
      objectid: "DEBE3DHRvSUoxIfN",
      part: berlinPart,
      cut: [
        [392398, 5819980],
        [392405, 5819955],
      ],
    });
    expectClosed(continuing);
    expectClosed(created);
    const kept = new Set([berlinPart.ground, ...berlinPart.onEdge].map((s) => s?.objectid));
    const keptHere = children(continuing).filter(([id]) => kept.has(id));
    expect(keptHere.length).toBeGreaterThan(1);
    expect(children(created).some(([id]) => kept.has(id))).toBe(false);
  });
});
