import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { metres, sketchLabels } from "./sketch-labels.ts";

/** Plan coordinates of a point in a frame whose plan is x east, y north. */
const plan = (p: THREE.Vector3): [number, number] => [p.x, p.y];
const at = (x: number, y: number) => new THREE.Vector3(x, y, 0);

const drawing = {
  tool: "draw" as const,
  corners: [] as THREE.Vector3[],
  points: [] as THREE.Vector3[],
  closed: false,
  cursor: undefined,
  snapped: undefined,
  guideAnchor: undefined,
  parts: undefined,
  plan,
};

describe("sketchLabels", () => {
  it("gives each edge its length and an outline of three corners its area", () => {
    const corners = [at(0, 0), at(4, 0), at(4, 3)];
    const { labels } = sketchLabels({ ...drawing, corners, points: corners, closed: true });
    expect(labels.map((label) => [label.kind, label.text])).toEqual([
      ["length", "4.00 m"],
      ["length", "3.00 m"],
      ["length", "5.00 m"],
      ["area", "6.0 m²"],
    ]);
  });

  it("says when the edge to the cursor would cross the outline", () => {
    const corners = [at(0, 0), at(10, 0), at(10, 10), at(5, -5)];
    const cursor = at(5, 5);
    const shown = sketchLabels({ ...drawing, corners, points: [...corners, cursor], cursor });
    expect(shown.crossing).toBe(true);
    expect(shown.labels.at(-2)).toMatchObject({ kind: "length crossing" });
  });

  it("does not say so when the edge to the cursor crosses nothing", () => {
    const corners = [at(0, 0), at(10, 0), at(10, 10)];
    const cursor = at(0, 10);
    const shown = sketchLabels({ ...drawing, corners, points: [...corners, cursor], cursor });
    expect(shown.crossing).toBe(false);
    expect(shown.labels.some((label) => label.kind === "length crossing")).toBe(false);
  });

  it("measures an outline while one of its corners is dragged, and says when it crosses itself", () => {
    const square = [at(0, 0), at(4, 0), at(4, 4), at(0, 4)];
    const held = sketchLabels({ ...drawing, tool: "hold", points: square, closed: true });
    expect(held.crossing).toBe(false);
    expect(held.labels.map((label) => label.text)).toContain("16.0 m²");
    const crossed = [at(0, 0), at(4, 0), at(-2, 2), at(0, 4)];
    expect(sketchLabels({ ...drawing, tool: "hold", points: crossed, closed: true }).crossing).toBe(
      true,
    );
  });

  it("marks what the cursor snapped to", () => {
    const cursor = at(2, 2);
    const { labels } = sketchLabels({ ...drawing, points: [cursor], cursor, snapped: "corner" });
    expect(labels).toEqual([{ text: "", at: cursor, kind: "snap snap-corner" }]);
  });

  it("gives an opening placed with the point tool its width and height only", () => {
    const points = [at(0, 0), at(1.2, 0), at(1.2, 2.1), at(0, 2.1)];
    const { labels } = sketchLabels({ ...drawing, tool: "point", points, closed: true });
    expect(labels.map((label) => label.text)).toEqual([metres(1.2), metres(2.1)]);
  });

  it("says nothing with the select tool", () => {
    const points = [at(0, 0), at(4, 0), at(4, 3)];
    expect(sketchLabels({ ...drawing, tool: "select", points, closed: true }).labels).toEqual([]);
  });
});
