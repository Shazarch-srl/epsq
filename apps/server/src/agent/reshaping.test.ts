import type { ExistingSurface, Shell3, Vec2 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import {
  parseRoof,
  proposedMerge,
  proposedRoof,
  proposedSplit,
  proposedSurfaceClasses,
  type ReshapeDeps,
  shapeOf,
} from "./reshaping.ts";

/** The surfaces of a flat-roofed block 6 m high, as the database gives them. */
function block(id: string, x0: number, y0: number, x1: number, y1: number): ExistingSurface[] {
  return prism(id, [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);
}

/** A flat-roofed prism 6 m high over counter-clockwise corners. */
function prism(id: string, corners: readonly Vec2[]): ExistingSurface[] {
  return [
    {
      objectid: `${id}-ground`,
      className: "con:GroundSurface",
      rings: [[...corners].reverse().map(([x, y]) => [x, y, 0] as const)],
    },
    ...corners.map((a, i): ExistingSurface => {
      const b = corners[(i + 1) % corners.length] as Vec2;
      const ring = [
        [a[0], a[1], 0],
        [b[0], b[1], 0],
        [b[0], b[1], 6],
        [a[0], a[1], 6],
      ] as const;
      return { objectid: `${id}-wall-${i}`, className: "con:WallSurface", rings: [ring] };
    }),
    {
      objectid: `${id}-roof`,
      className: "con:RoofSurface",
      rings: [corners.map(([x, y]) => [x, y, 6] as const)],
    },
  ];
}

const FEATURES: Record<string, { id: number; className: string; surfaces: ExistingSurface[] }> = {
  big: { id: 1, className: "bldg:BuildingPart", surfaces: block("big", 0, 0, 20, 10) },
  small: { id: 2, className: "bldg:BuildingPart", surfaces: block("small", 20, 0, 25, 10) },
  apart: { id: 3, className: "bldg:BuildingPart", surfaces: block("apart", 40, 0, 45, 10) },
  house: { id: 4, className: "bldg:Building", surfaces: block("house", 25, 0, 30, 10) },
  // A corner 4 mm from the first, as some surveyed footprints have.
  close: {
    id: 5,
    className: "bldg:BuildingPart",
    surfaces: prism("close", [
      [60, 0],
      [60.004, 0],
      [80, 0],
      [80, 10],
      [60, 10],
    ]),
  },
};

/** A block with an LoD 3 shell and a window 2 m along its south wall, 1 m up. */
const OPENED = block("opened", 0, 0, 20, 10).map((s) => ({ ...s, lod3: true as const }));
const SHELL: Shell3 = {
  solid: true,
  surfaces: OPENED.map((s) => {
    const polygons = s.rings.map((exterior) => ({ exterior }));
    const window = {
      objectid: "opened-window",
      className: "con:WindowSurface",
      polygons: [
        {
          exterior: [
            [2, 0, 1],
            [3.2, 0, 1],
            [3.2, 0, 2.5],
            [2, 0, 2.5],
          ] as const,
        },
      ],
    };
    const fillings = s.objectid === "opened-wall-0" ? [window] : [];
    return {
      objectid: s.objectid,
      className: s.className,
      lod2: polygons,
      lod3: polygons,
      fillings,
    };
  }),
};

function deps(shell?: Shell3): ReshapeDeps {
  let n = 0;
  const features: typeof FEATURES = {
    ...FEATURES,
    opened: { id: 6, className: "bldg:Building", surfaces: OPENED },
  };
  return {
    current: async (objectid) => features[objectid],
    surfaces: async (id) => Object.values(features).find((f) => f.id === id)?.surfaces,
    shell: async () => shell,
    newId: () => String(++n),
  };
}

const flat = { roof: "flat", eavesHeight: 6 };
const errorOf = (p: { ok: boolean; error?: string }) => (p.ok ? undefined : p.error);

describe("parseRoof", () => {
  it("reads the roof the tools take, and refuses an unknown type", () => {
    expect(parseRoof({ roof: "shed", eavesHeight: 3, ridgeHeight: 6, ridgeAcross: true })).toEqual({
      ok: true,
      roof: { type: "shed", ridgeHeight: 6, ridgeAcross: true },
      eavesHeight: 3,
    });
    expect(
      parseRoof({ roof: "shed", eavesHeight: 3, ridgeHeight: 6, slopeReversed: true }),
    ).toEqual({
      ok: true,
      roof: { type: "shed", ridgeHeight: 6, slopeReversed: true },
      eavesHeight: 3,
    });
    expect(parseRoof({ roof: "gable", eavesHeight: 3, ridgeHeight: 6, ridgeAcross: true })).toEqual(
      { ok: true, roof: { type: "gable", ridgeHeight: 6, ridgeAcross: true }, eavesHeight: 3 },
    );
    expect(parseRoof({ roof: "dome", eavesHeight: 3 })).toEqual({
      ok: false,
      error: "roof is flat, shed, gable or hip.",
    });
  });
});

describe("shapeOf", () => {
  it("gives a part's footprint and heights, and nothing for what it cannot read", () => {
    expect(shapeOf(FEATURES.small?.surfaces)).toEqual({
      footprint: [
        [20, 0],
        [25, 0],
        [25, 10],
        [20, 10],
      ],
      area: 50,
      baseHeight: 0,
      eavesHeight: 6,
      ridgeHeight: 6,
    });
    expect(shapeOf([])).toBeUndefined();
    expect(shapeOf(undefined)).toBeUndefined();
  });
});

describe("proposed reshapes", () => {
  it("correct a roof keeping the walls and ground", async () => {
    const proposed = await proposedRoof(deps(), {
      objectid: "big",
      ...flat,
      roof: "gable",
      ridgeHeight: 9,
    });
    if (!proposed.ok) throw new Error(proposed.error);
    expect(proposed.operation.name).toBe("reshape-feature");
    // A gable over 20 × 10 m: the ridge at 9 m runs along the long side.
    expect(JSON.stringify(proposed.operation.params)).toContain("[0,5,9]");
    expect(JSON.stringify(proposed.operation.params)).toContain("big-wall-0");
  });

  it("correct a roof carrying the openings, and refuse when they cannot be read", async () => {
    const gable = { objectid: "opened", ...flat, roof: "gable", ridgeHeight: 9 };
    const proposed = await proposedRoof(deps(SHELL), gable);
    if (!proposed.ok) throw new Error(proposed.error);
    expect(JSON.stringify(proposed.operation.params)).toContain('"objectid":"opened-window"');
    expect(JSON.stringify(proposed.operation.params)).toContain("core:lod3Solid");
    expect(errorOf(await proposedRoof(deps(), gable))).toContain("openings were not read");
  });

  it("join corners closer than 1 cm only when told to", async () => {
    const refused = errorOf(await proposedRoof(deps(), { objectid: "close", ...flat }));
    expect(refused).toContain("closer than 1 cm");
    expect(refused).toContain("joinCloseCorners: true");
    const joined = await proposedRoof(deps(), {
      objectid: "close",
      ...flat,
      joinCloseCorners: true,
    });
    if (!joined.ok) throw new Error(joined.error);
    expect(JSON.stringify(joined.operation.params)).toContain('"joinCloseCorners":true');
  });

  it("split so the larger piece continues unless told otherwise", async () => {
    const cut = [
      [15, -5],
      [15, 15],
    ];
    const larger = await proposedSplit(deps(), { objectid: "big", cut, left: flat, right: flat });
    if (!larger.ok) throw new Error(larger.error);
    const params = larger.operation.params as { feature: { objectid: string }; pieces: unknown[] };
    expect(params.feature.objectid).toBe("big");
    // Left of a cut walked north is west: the 15 m piece, from x = 0.
    expect(JSON.stringify(params.feature)).toContain("[0,0,0]");
    const told = await proposedSplit(deps(), {
      objectid: "big",
      cut,
      left: flat,
      right: flat,
      continuing: "right",
    });
    if (!told.ok) throw new Error(told.error);
    const right = JSON.stringify((told.operation.params as { feature: unknown }).feature);
    expect(right).not.toContain("[0,0,0]");
  });

  it("refuse a split whose cut or roofs are not given right", async () => {
    const d = deps();
    expect(
      errorOf(await proposedSplit(d, { objectid: "big", cut: [[1, 2]], left: flat, right: flat })),
    ).toBe("cut is two points [x, y] in the database CRS.");
    const cut = [
      [15, -5],
      [15, 15],
    ];
    expect(errorOf(await proposedSplit(d, { objectid: "big", cut, left: flat }))).toBe(
      "right: roof is flat, shed, gable or hip.",
    );
    expect(
      errorOf(
        await proposedSplit(d, { objectid: "big", cut, left: flat, right: flat, continuing: "up" }),
      ),
    ).toBe("continuing is left or right.");
    expect(
      errorOf(await proposedSplit(d, { objectid: "gone", cut, left: flat, right: flat })),
    ).toBe("There is no current feature gone.");
  });

  it("merge touching features into the largest, and refuse what cannot be merged", async () => {
    const merged = await proposedMerge(deps(), { objectids: ["small", "big"], ...flat });
    if (!merged.ok) throw new Error(merged.error);
    expect(merged.operation.params).toMatchObject({
      feature: { objectid: "big" },
      merged: ["small"],
    });
    const d = deps();
    expect(errorOf(await proposedMerge(d, { objectids: ["big"], ...flat }))).toBe(
      "objectids names two or more different features.",
    );
    expect(
      errorOf(
        await proposedMerge(d, { objectids: ["big", "small"], continuing: "apart", ...flat }),
      ),
    ).toBe("continuing is one of objectids.");
    expect(errorOf(await proposedMerge(d, { objectids: ["small", "house"], ...flat }))).toBe(
      "Only features of one class are merged.",
    );
    expect(errorOf(await proposedMerge(d, { objectids: ["big", "apart"], ...flat }))).toBe(
      "They do not share a stretch of wall.",
    );
  });

  it("give a surface another class as a new surface, recording the classes chosen", async () => {
    // The big block as Berlin's data models bridges: its ground read as a wall.
    const surfaces = block("big", 0, 0, 20, 10).map((s) => ({
      objectid: s.objectid,
      className: "con:WallSurface",
      lod2: s.rings.map((exterior) => ({ exterior })),
      lod3: [],
      fillings: [],
    }));
    const classes = { "big-ground": "con:GroundSurface" };
    const proposed = await proposedSurfaceClasses(deps({ solid: true, surfaces }), {
      objectid: "big",
      classes,
    });
    if (!proposed.ok) throw new Error(proposed.error);
    expect(proposed.operation.params).toMatchObject({
      generator: { tool: "epsq surface classes", inputs: { classes } },
    });
    expect(JSON.stringify(proposed.operation.params)).not.toContain('"objectid":"big-ground"');
  });

  it("refuse surface classes that are not class names, or a feature that is not current", async () => {
    const shell = deps({ solid: true, surfaces: [] });
    expect(
      errorOf(await proposedSurfaceClasses(shell, { objectid: "big", classes: { a: 1 } })),
    ).toBe("classes maps surface objectids to class names.");
    expect(errorOf(await proposedSurfaceClasses(shell, { objectid: "gone", classes: {} }))).toBe(
      "There is no current feature gone.",
    );
  });
});
