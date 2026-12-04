import type { Polygon, Vec3 } from "@gromatica/geometry";
import { describe, expect, it } from "vitest";
import { invalidShell } from "./invalid-shell.ts";

const p = (x: number, y: number, z: number): Vec3 => [390000 + x, 5820000 + y, 34 + z];
const box: (Polygon & { id: string })[] = [
  [p(0, 0, 0), p(0, 3, 0), p(2, 3, 0), p(2, 0, 0)],
  [p(0, 0, 4), p(2, 0, 4), p(2, 3, 4), p(0, 3, 4)],
  [p(0, 0, 0), p(2, 0, 0), p(2, 0, 4), p(0, 0, 4)],
  [p(2, 0, 0), p(2, 3, 0), p(2, 3, 4), p(2, 0, 4)],
  [p(2, 3, 0), p(0, 3, 0), p(0, 3, 4), p(2, 3, 4)],
  [p(0, 3, 0), p(0, 0, 0), p(0, 0, 4), p(0, 3, 4)],
].map((exterior, i) => ({ id: `face-${i + 1}`, exterior: [...exterior, exterior[0] as Vec3] }));
const flip = (polygon: Polygon & { id: string }) => ({
  ...polygon,
  exterior: [...polygon.exterior].reverse(),
});
const codes = (polygons: (Polygon & { id: string })[]) =>
  invalidShell
    .check({ objectid: "B1", solidId: "B1-solid", polygons }, invalidShell.defaults)
    .map((f) => f.details.val3dityCode);

describe("geometry.invalid-shell", () => {
  it("accepts a closed, outward box", () => {
    expect(codes(box)).toEqual([]);
  });

  it("reports too few faces (301)", () => {
    expect(codes(box.slice(0, 3))).toEqual([301]);
  });

  it("reports a gap (302)", () => {
    expect(codes(box.slice(1))).toEqual([302]);
  });

  it("reports an edge shared by three faces (303)", () => {
    const fin = {
      id: "fin",
      exterior: [p(0, 0, 4), p(2, 0, 4), p(2, -1, 5), p(0, -1, 5), p(0, 0, 4)],
    };
    expect(codes([...box, fin])).toEqual([302, 303]);
  });

  it("reports separate pieces (305)", () => {
    const far = box.map((f) => ({
      ...f,
      exterior: f.exterior.map(([x, y, z]): Vec3 => [x + 10, y, z]),
    }));
    expect(codes([...box, ...far])).toEqual([305]);
  });

  it("names the faces pointing the wrong way (307)", () => {
    const [finding] = invalidShell.check(
      { objectid: "B1", solidId: "B1-solid", polygons: box.map((f, i) => (i === 3 ? flip(f) : f)) },
      invalidShell.defaults,
    );
    expect(finding).toMatchObject({ details: { val3dityCode: 307, polygonIndexes: [3] } });
    expect(finding?.message).toContain("faces face-4 point the other way");
  });

  it("reports a shell turned inside out (405)", () => {
    expect(codes(box.map(flip))).toEqual([405]);
  });
});
