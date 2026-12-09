import { describe, expect, it } from "vitest";
import { CLASS_OF } from "./building.ts";
import type { Vec3 } from "./planarity.ts";
import { type BoundaryPolygon, standingGround } from "./standing-ground.ts";

/** A square 10 m wide at height `z`, facing down (clockwise seen from above) unless `up`. */
function square(objectid: string, className: string, z: number, up = false) {
  const ring: Vec3[] = [
    [0, 0, z],
    [0, 10, z],
    [10, 10, z],
    [10, 0, z],
  ];
  return { surface: objectid, objectid, className, ring: up ? ring.reverse() : ring };
}

/** A strip sloping from `z0` to `z1` along x, facing down. */
function slope(objectid: string, z0: number, z1: number): BoundaryPolygon<string> {
  const ring: Vec3[] = [
    [0, 0, z0],
    [0, 5, z0],
    [10, 5, z1],
    [10, 0, z1],
  ];
  return { surface: objectid, objectid, className: CLASS_OF.wall, ring };
}

const roof = square("roof", CLASS_OF.roof, 50, true);

describe("standingGround", () => {
  it("stands on the single ground polygon", () => {
    const ground = square("ground", CLASS_OF.ground, 0);
    expect(standingGround([ground, roof])).toEqual({ ok: true, ground });
  });

  it("says how many ground polygons it stands on when there is more than one", () => {
    const grounds = [square("a", CLASS_OF.ground, 0), square("b", CLASS_OF.ground, 0)];
    expect(standingGround(grounds)).toMatchObject({
      ok: false,
      problem: { message: "It stands on 2 ground polygons; the tools need a footprint of one." },
    });
  });

  it("names the level base classified otherwise, which as a ground surface would do", () => {
    const base = square("base", CLASS_OF.wall, 36.45);
    expect(standingGround([base, roof])).toMatchObject({
      ok: false,
      problem: {
        remedy: { kind: "classify-base", base: "base" },
        message:
          "Its base, a level polygon facing down at 36.45 m, is a con:WallSurface, not a con:GroundSurface.",
      },
    });
  });

  it("says a base of several level polygons needs to be one", () => {
    const bases = [square("a", CLASS_OF.wall, 0), square("b", CLASS_OF.wall, 0)];
    const result = standingGround([...bases, roof]);
    expect(result).toMatchObject({
      ok: false,
      problem: { message: expect.stringContaining("2 level polygons") },
    });
    expect(result.ok || result.problem.remedy).toBeUndefined();
  });

  it("says no class change helps a sloping underside, as under a bridge deck", () => {
    const deck = [slope("a", 36.45, 36.98), slope("b", 36.98, 37.52)];
    expect(standingGround([...deck, roof])).toMatchObject({
      ok: false,
      problem: {
        message:
          "It does not stand on level ground: its underside is 2 polygons facing down, sloping, between 36.45 and 37.52 m, and none is a ground surface. The tools need one level ground polygon, which no class change would give it.",
      },
    });
  });

  it("names no base when the underside slopes down to it, as a bridge deck's end does", () => {
    const end = square("end", CLASS_OF.wall, 36.45);
    const result = standingGround([end, slope("deck", 36.45, 37.52), roof]);
    expect(result).toMatchObject({
      ok: false,
      problem: {
        message: expect.stringContaining("which no class change would give it"),
        remedy: { kind: "none" },
      },
    });
  });

  it("still names the base under an overhang's sloping underside, higher up", () => {
    const base = square("base", CLASS_OF.wall, 0);
    expect(standingGround([base, slope("overhang", 3, 4), roof])).toMatchObject({
      ok: false,
      problem: { remedy: { kind: "classify-base", base: "base" } },
    });
  });

  it("says it has no base when nothing faces down", () => {
    expect(standingGround([roof])).toMatchObject({
      ok: false,
      problem: { message: expect.stringContaining("faces down") },
    });
  });
});
