import { buildMeshBatch, type Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import {
  crossesOutline,
  facadeNear,
  facadesOf,
  guideFrom,
  type PlanPoint,
  planArea,
  rectangleFrom,
  segmentNear,
  snapToGuides,
  snapTracesNear,
  squareTo,
} from "./sketch.ts";

describe("squareTo", () => {
  it("keeps the first edge east–west or north–south", () => {
    expect(squareTo([0, 0], undefined, [10, 2])).toEqual([10, 0]);
    expect(squareTo([0, 0], undefined, [1, -7])).toEqual([0, -7]);
  });

  it("goes across the last edge at a right angle when the pointer is nearer that way", () => {
    // Last edge runs east; the pointer is up and a little ahead.
    const [x, y] = squareTo([10, 0], [0, 0], [11, 8]);
    expect(x).toBeCloseTo(10);
    expect(y).toBeCloseTo(8);
  });

  it("goes on along the last edge when the pointer is nearer that way", () => {
    // Last edge runs north-east; the pointer is further along it, slightly off.
    const [x, y] = squareTo([1, 1], [0, 0], [3, 2.8]);
    expect(x).toBeCloseTo(2.9);
    expect(y).toBeCloseTo(2.9);
  });

  it("treats a zero-length last edge like no edge", () => {
    expect(squareTo([5, 5], [5, 5], [5, 9])).toEqual([5, 9]);
  });
});

describe("planArea", () => {
  it("measures a 12 × 8 m rectangle whichever way it is drawn", () => {
    const rectangle = [
      [0, 0],
      [12, 0],
      [12, 8],
      [0, 8],
    ] as const;
    expect(planArea(rectangle)).toBe(96);
    expect(planArea([...rectangle].reverse())).toBe(96);
  });

  it("is zero for fewer than three corners or corners on a line", () => {
    expect(planArea([[0, 0]])).toBe(0);
    expect(
      planArea([
        [0, 0],
        [1, 1],
        [2, 2],
      ]),
    ).toBe(0);
  });
});

describe("crossesOutline", () => {
  const corners = [
    [0, 0],
    [10, 0],
    [10, 10],
  ] as const;

  it("flags an edge that would cut through an earlier one", () => {
    expect(crossesOutline(corners, [5, -5])).toBe(true);
  });

  it("lets an edge go on without crossing, or close on the first corner", () => {
    expect(crossesOutline(corners, [0, 10])).toBe(false);
    expect(crossesOutline(corners, [0, 0])).toBe(false);
  });

  it("has nothing to cross with fewer than three corners", () => {
    expect(crossesOutline([[0, 0]], [5, 5])).toBe(false);
    expect(crossesOutline([], [5, 5])).toBe(false);
  });
});

describe("facadesOf", () => {
  // A 10 × 6 m box, 5 m high, meshed as the server sends it: z is up.
  const box = (() => {
    const [w, d, h] = [10, 6, 5];
    const ring = (z: number): Vec3[] => [
      [0, 0, z],
      [w, 0, z],
      [w, d, z],
      [0, d, z],
    ];
    const wall = (a: Vec3, b: Vec3): Vec3[] => [a, b, [b[0], b[1], h], [a[0], a[1], h]];
    const foot = ring(0);
    const surfaces = [
      { exterior: ring(h) },
      { exterior: [...foot].reverse() },
      ...foot.map((a, i) => ({ exterior: wall(a, foot[(i + 1) % 4] as Vec3) })),
    ];
    return buildMeshBatch(
      [0, 0, 0],
      [{ id: 1, objectid: "b", className: "x:Building" }],
      surfaces.map((polygon) => ({ feature: 0, className: "x:Surface", polygon })),
    );
  })();
  const toPlan = (i: number): PlanPoint => [
    box.positions[3 * i] ?? 0,
    box.positions[3 * i + 1] ?? 0,
  ];

  it("gives the walls' lines in plan, not the roof's or the ground's diagonals", () => {
    const facades = facadesOf(box, [0, 0, 1], toPlan);
    // Two triangles per wall, each spanning the wall's width.
    expect(facades).toHaveLength(8);
    const lengths = facades.map(([[x0, y0], [x1, y1]]) => Math.hypot(x1 - x0, y1 - y0));
    expect(lengths.map((l) => Math.round(l)).sort((a, b) => a - b)).toEqual([
      6, 6, 6, 6, 10, 10, 10, 10,
    ]);
  });
});

describe("facadeNear", () => {
  const facades = [
    [
      [0, 0],
      [10, 10],
    ],
    [
      [0, 20],
      [10, 20],
    ],
  ] as const;

  it("gives the direction of the nearest facade within the radius", () => {
    const [x, y] = facadeNear([5, 4], facades, 3) ?? [0, 0];
    expect(x).toBeCloseTo(Math.SQRT1_2);
    expect(y).toBeCloseTo(Math.SQRT1_2);
    expect(facadeNear([5, 19], facades, 3)).toEqual([1, 0]);
  });

  it("gives none when no facade is that near", () => {
    expect(facadeNear([30, 30], facades, 3)).toBeUndefined();
  });
});

describe("rectangleFrom", () => {
  it("puts the other side as deep as the pointer, on its side", () => {
    expect(rectangleFrom([0, 0], [10, 0], [4, 6])).toEqual([
      [10, 6],
      [0, 6],
    ]);
    expect(rectangleFrom([0, 0], [10, 0], [4, -3])).toEqual([
      [10, -3],
      [0, -3],
    ]);
  });

  it("takes a typed depth on the pointer's side", () => {
    expect(rectangleFrom([0, 0], [10, 0], [4, -0.5], 8)).toEqual([
      [10, -8],
      [0, -8],
    ]);
  });

  it("follows a side at any angle", () => {
    const [c, d] = rectangleFrom([0, 0], [3, 4], [-4, 3]) ?? [];
    expect(c?.[0]).toBeCloseTo(-1);
    expect(c?.[1]).toBeCloseTo(7);
    expect(d?.[0]).toBeCloseTo(-4);
    expect(d?.[1]).toBeCloseTo(3);
  });

  it("makes none from a point, or with no depth", () => {
    expect(rectangleFrom([0, 0], [0.05, 0], [0, 5])).toBeUndefined();
    expect(rectangleFrom([0, 0], [10, 0], [5, 0.01])).toBeUndefined();
    expect(rectangleFrom([0, 0], [10, 0], [5, 3], 0)).toBeUndefined();
  });
});

describe("segmentNear", () => {
  it("finds the nearest segment within reach, and none beyond", () => {
    const street = [
      [0, 0],
      [20, 0],
    ] as const;
    const side = [
      [20, 0],
      [20, 15],
    ] as const;
    expect(segmentNear([5, 2], [street, side], 5)).toBe(street);
    expect(segmentNear([19, 6], [street, side], 5)).toBe(side);
    expect(segmentNear([5, 9], [street, side], 5)).toBeUndefined();
  });
});

describe("snapTracesNear", () => {
  const street = [
    [-20, 0],
    [20, 0],
  ] as const;
  const side = [
    [20, 0],
    [20, 15],
  ] as const;

  it("keeps nearby corners and edges, including edges whose endpoints are further away", () => {
    expect(
      snapTracesNear([0, 1], 3, {
        corners: [
          [1, 0],
          [20, 0],
        ],
        edges: [street, side],
      }),
    ).toEqual({ corners: [[1, 0]], edges: [street] });
  });

  it("draws coincident corners and a facade shared by two triangles only once", () => {
    expect(
      snapTracesNear([0, 1], 3, {
        corners: [
          [1, 0],
          [1, 0],
        ],
        edges: [street, [street[1], street[0]]],
      }),
    ).toEqual({ corners: [[1, 0]], edges: [[street[1], street[0]]] });
  });
});

describe("guideFrom", () => {
  const street = [
    [0, 0],
    [20, 0],
  ] as const;

  it("runs along the line with no distance", () => {
    expect(guideFrom(street, [5, 4], 0)).toEqual({ through: [0, 0], along: [1, 0] });
  });

  it("runs parallel at the distance, on the pointer's side", () => {
    expect(guideFrom(street, [5, 4], 3)).toEqual({ through: [0, 3], along: [1, 0] });
    expect(guideFrom(street, [5, -1], 3)).toEqual({ through: [0, -3], along: [1, 0] });
  });
});

describe("snapToGuides", () => {
  const behind = { through: [0, 3], along: [1, 0] } as const;
  const across = { through: [8, 0], along: [0, 1] } as const;
  const side = [
    [20, -5],
    [20, 15],
  ] as const;

  it("snaps to where two guides cross", () => {
    expect(snapToGuides([8.3, 2.8], [behind, across], [], 0.5)).toEqual({
      kind: "crossing",
      point: [8, 3],
    });
  });

  it("snaps to where a guide meets a facade, not past its end", () => {
    const hit = snapToGuides([19.8, 3.2], [behind], [side], 0.5);
    expect(hit?.kind).toBe("crossing");
    expect(hit?.point[0]).toBeCloseTo(20);
    expect(hit?.point[1]).toBeCloseTo(3);
    const short = [
      [20, 5],
      [20, 15],
    ] as const;
    expect(snapToGuides([19.8, 3.2], [behind], [short], 0.5)?.kind).toBe("guide");
  });

  it("snaps onto the nearest guide, and leaves a point far from all", () => {
    expect(snapToGuides([40, 3.3], [behind, across], [], 0.5)).toEqual({
      kind: "guide",
      point: [40, 3],
    });
    expect(snapToGuides([40, 6], [behind, across], [], 0.5)).toBeUndefined();
  });
});
