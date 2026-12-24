/** The exit check of roadmap R13, without the screen: what is typed and dragged is what is added. */
import { assembleBuilding, shapeRings, toFootprint, type Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { buildFeature } from "../build-feature.ts";
import { MAKERS } from "../makers.ts";
import { stepBack, withStep } from "../tool-history.ts";
import { DEFAULT_SHAPE, type Shape } from "../tool-inputs.ts";
import { draggedHeight, roofGrips } from "./grips.ts";
import { readTyped } from "./typed-corner.ts";

const BUILDING = MAKERS.find((maker) => maker.kind === "building");
const BASE = 30;

/** The footprint of the corners typed one after the other. */
function typedFootprint(...typed: string[]) {
  const corners = typed.map((text) => {
    const read = readTyped(text);
    if (read?.kind !== "place") throw new Error(`"${text}" is no place`);
    return read.at;
  });
  const outline = toFootprint(corners);
  if (!outline.ok) throw new Error("the test's footprint is valid");
  return outline.footprint;
}

function built(id: string, footprint: ReturnType<typeof typedFootprint>, shape: Shape) {
  if (BUILDING === undefined) throw new Error("a building can be drawn");
  const corners = footprint.points.map(([x, y]) => ({
    ecef: [0, 0, 0] as Vec3,
    crs: [x, y, BASE] as Vec3,
  }));
  const made = buildFeature(BUILDING, id, corners, footprint, shape, true);
  if (made?.ok !== true) throw new Error("the test's part is valid");
  return made.feature;
}

describe("drawing and adjusting a building of two parts", () => {
  const main = typedFootprint(
    "392760 5818875",
    "392780 5818875",
    "392780 5818887",
    "392760 5818887",
  );
  const annex = typedFootprint(
    "392780 5818875",
    "392786 5818875",
    "392786 5818883",
    "392780 5818883",
  );
  const shape: Shape = { ...DEFAULT_SHAPE, base: String(BASE) };

  it("measures the footprint as it was typed", () => {
    expect(main.area).toBeCloseTo(240);
    expect(annex.area).toBeCloseTo(48);
  });

  it("adds the parts with the very surfaces shown, but for the wall they share", () => {
    const parts = [built("main", main, shape), built("annex", annex, { ...shape, roof: "flat" })];
    const building = assembleBuilding("building", [], parts, false);
    if (!building.ok) throw new Error("the test's building is valid");
    const added = new Set(shapeRings(building.feature).map((ring) => ring.join(" ")));
    const changed = parts.flatMap(shapeRings).filter((ring) => !added.has(ring.join(" ")));
    expect(changed.every((ring) => ring.every(([x]) => x === 392780))).toBe(true);
  });

  it("raises the ridge by its handle, and undo gives the shape as it was", () => {
    const before = built("main", main, shape);
    let now = shape;
    const [ridge] = roofGrips({
      shape,
      base: BASE,
      built: before,
      middle: [392770, 5818881],
      set: (patch) => {
        now = { ...now, ...patch };
      },
    });
    if (ridge === undefined) throw new Error("a gable roof has a ridge to hold");
    expect(ridge.at[2]).toBe(BASE + 9);
    const steps = withStep({ past: [], future: [], open: undefined }, shape, "ridge");
    ridge.set(draggedHeight(ridge, 11.376));
    expect(now.ridge).toBe("11.38");
    const raised = JSON.stringify(built("main", main, now));
    expect(raised).toContain(String(BASE + 11.38));
    expect(raised).not.toBe(JSON.stringify(before));

    const undone = stepBack(steps, now);
    expect(undone && built("main", main, undone.to)).toEqual(before);
  });
});
