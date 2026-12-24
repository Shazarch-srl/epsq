import { type GeometryTree, type NewPolygon, openRing, type Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { compare, tally, toTu3d, type Val3dityReport } from "./val3dity.ts";

const polygon = (objectid: string, ...corners: Vec3[]): NewPolygon => ({
  objectid,
  exterior: [...corners, corners[0] as Vec3],
});
const [a, b, c, d]: [Vec3, Vec3, Vec3, Vec3] = [
  [0, 0, 0],
  [4, 0, 0],
  [0, 3, 0],
  [0, 0, 2],
];
const faces = [
  polygon("base", a, c, b),
  polygon("front", a, b, d),
  polygon("left", a, d, c),
  polygon("slope", b, c, d),
];
/** A tetrahedron whose slope is a surface of its own, shared with the solid. */
const tetrahedron = (polygons: readonly NewPolygon[]): GeometryTree => ({
  objectid: "house",
  geometries: [
    { geometry: { type: "Solid", objectid: "solid", shellObjectid: "shell", polygons } },
  ],
  children: [
    {
      property: "core:boundary",
      feature: {
        objectid: "roof",
        geometries: [
          { geometry: { type: "MultiSurface", objectid: "roof-ms", polygons: faces.slice(3) } },
        ],
        children: [],
      },
    },
  ],
});
/** A report that gives the feature at each place these errors. */
const report = (...codes: number[][]): Val3dityReport => ({
  val3dity_version: "2.7.0",
  parameters: {},
  features: codes.map((list, id) => ({
    id: String(id),
    errors: list.map((code) => ({ code, info: "" })),
  })),
});

describe("the file val3dity reads", () => {
  it("holds each polygon once, on the surface that shares it, and each solid", () => {
    const { polygons, solids } = toTu3d([tetrahedron(faces)]);
    expect(polygons.features.map((f) => Object.values(f.properties))).toEqual([
      ["roof", "slope"],
      ["house", "base"],
      ["house", "front"],
      ["house", "left"],
    ]);
    expect(solids.features.map((f) => f.properties)).toEqual([{ objectid: "house", id: "solid" }]);
  });

  it("writes open rings as indices into the corners, each corner once", () => {
    const { geometry } = toTu3d([tetrahedron(faces)]).solids.features[0] ?? {};
    expect(geometry?.vertices).toEqual([a, c, b, d]);
    expect(geometry?.boundaries).toEqual([[[[0, 1, 2]], [[0, 2, 3]], [[0, 3, 1]], [[2, 1, 3]]]]);
    expect(openRing(faces[0]?.exterior ?? [])).toHaveLength(3);
  });
});

describe("the comparison", () => {
  it("runs EPSq's rules on the file and sets val3dity's answers beside", () => {
    const { solids } = toTu3d([tetrahedron(faces.slice(0, 3)), tetrahedron(faces)]);
    const [open, closed] = compare(solids, report([301], []));
    expect([...(open?.epsq.keys() ?? [])]).toEqual([301]);
    expect([...(open?.val3dity.keys() ?? [])]).toEqual([301]);
    expect([closed?.epsq.size, closed?.val3dity.size]).toEqual([0, 0]);
  });

  it("counts per code what both say and what one says alone", () => {
    const { solids } = toTu3d([tetrahedron(faces.slice(0, 3)), tetrahedron(faces)]);
    expect(tally(compare(solids, report([301], [306])))).toEqual([
      { code: 301, both: 1, epsqOnly: 0, val3dityOnly: 0 },
      { code: 306, both: 0, epsqOnly: 0, val3dityOnly: 1 },
    ]);
  });

  it("refuses a report that is not of the file", () => {
    const { polygons } = toTu3d([tetrahedron(faces)]);
    expect(() => compare(polygons, report([]))).toThrow(/another file/);
  });
});
