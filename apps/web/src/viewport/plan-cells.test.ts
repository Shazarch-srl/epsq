import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { cornersAround, edgesAround, emptyCells, fileCorner, fileEdge } from "./plan-cells.ts";
import type { PlanSegment } from "./sketch.ts";

describe("plan cells", () => {
  it("finds a corner filed near a point", () => {
    const cells = emptyCells();
    const corner = new THREE.Vector3(1, 2, 3);
    fileCorner(cells, [12, 4], corner);
    expect(cornersAround([cells], [14, 6], 1)).toEqual([corner]);
  });

  it("does not find a corner filed beyond the reach", () => {
    const cells = emptyCells();
    fileCorner(cells, [12, 4], new THREE.Vector3());
    expect(cornersAround([cells], [60, 4], 5)).toEqual([]);
  });

  it("finds a long edge from any cell along it, once", () => {
    const cells = emptyCells();
    const edge: PlanSegment = [
      [0, 5],
      [45, 5],
    ];
    fileEdge(cells, edge);
    expect(edgesAround([cells], [33, 6], 1)).toEqual([edge]);
    expect(edgesAround([cells], [20, 5], 15)).toEqual([edge]);
  });

  it("gathers corners from several sets of cells, the first set first", () => {
    const [model, drafts] = [emptyCells(), emptyCells()];
    const [a, b] = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(2, 0, 0)];
    fileCorner(drafts, [1, 1], b);
    fileCorner(model, [1, 1], a);
    expect(cornersAround([model, drafts], [1, 1], 1)).toEqual([a, b]);
  });
});
