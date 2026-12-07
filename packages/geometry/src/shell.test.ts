import { describe, expect, it } from "vitest";
import type { Polygon, Vec3 } from "./planarity.ts";
import { analyseShell } from "./shell.ts";

/** A 2 × 3 × 4 box at large CRS coordinates, every face outward. */
const [X, Y, Z] = [390000, 5820000, 34];
const p = (x: number, y: number, z: number): Vec3 => [X + x, Y + y, Z + z];
const box: Polygon[] = [
  [p(0, 0, 0), p(0, 3, 0), p(2, 3, 0), p(2, 0, 0)],
  [p(0, 0, 4), p(2, 0, 4), p(2, 3, 4), p(0, 3, 4)],
  [p(0, 0, 0), p(2, 0, 0), p(2, 0, 4), p(0, 0, 4)],
  [p(2, 0, 0), p(2, 3, 0), p(2, 3, 4), p(2, 0, 4)],
  [p(2, 3, 0), p(0, 3, 0), p(0, 3, 4), p(2, 3, 4)],
  [p(0, 3, 0), p(0, 0, 0), p(0, 0, 4), p(0, 3, 4)],
].map((exterior) => ({ exterior }));
const reversed = (polygon: Polygon): Polygon => ({ exterior: [...polygon.exterior].reverse() });

describe("analyseShell", () => {
  it("finds nothing wrong with a closed outward box and measures its volume", () => {
    const result = analyseShell(box);
    expect(result).toMatchObject({ holeEdges: 0, nonManifoldEdges: 0, components: 1, flipped: [] });
    expect(result.volume).toBeCloseTo(24, 9);
  });

  it("merges vertices within the snap tolerance", () => {
    const nudged = box.map((polygon, i) =>
      i === 1
        ? { exterior: polygon.exterior.map(([x, y, z]): Vec3 => [x + 0.0002, y, z]) }
        : polygon,
    );
    expect(analyseShell(nudged).holeEdges).toBe(0);
    expect(analyseShell(nudged, 0.0001).holeEdges).toBeGreaterThan(0);
  });

  it("counts and locates the edges around a missing face", () => {
    const open = analyseShell(box.slice(1));
    expect(open.holeEdges).toBe(4);
    // The missing face is the first: its corners are where the gap is.
    const gap = open.edgesAt.holes.flat().map((point) => point.join(","));
    expect(new Set(gap)).toEqual(new Set(box[0]?.exterior.map((point) => point.join(","))));
  });

  it("counts edges shared by more than two faces", () => {
    const fin: Polygon = { exterior: [p(0, 0, 4), p(2, 0, 4), p(2, -1, 5), p(0, -1, 5)] };
    const finned = analyseShell([...box, fin]);
    expect(finned.nonManifoldEdges).toBe(1);
    expect(finned.edgesAt.nonManifold).toEqual([[p(0, 0, 4), p(2, 0, 4)]]);
  });

  it("counts separate pieces", () => {
    const far = box.map((polygon) => ({
      exterior: polygon.exterior.map(([x, y, z]): Vec3 => [x + 10, y, z]),
    }));
    expect(analyseShell([...box, ...far]).components).toBe(2);
  });

  it("names the face oriented against the others", () => {
    const shell = box.map((polygon, i) => (i === 3 ? reversed(polygon) : polygon));
    expect(analyseShell(shell).flipped).toEqual([3]);
  });

  it("gives a negative volume when every face points inward", () => {
    const inward = analyseShell(box.map(reversed));
    expect(inward.flipped).toEqual([]);
    expect(inward.volume).toBeCloseTo(-24, 9);
  });
});
