import { describe, expect, it } from "vitest";
import { leavesAsCommitted, withOpenings, withoutOpenings } from "./opening-edits.ts";
import type { Opening, Shell3 } from "./openings.ts";

const window = (objectid: string, offset = 1): Opening => ({
  objectid,
  kind: "window",
  offset,
  sill: 1,
  width: 1,
  height: 1,
});
const openings = new Map([
  ["south", [window("a"), window("b", 3)]],
  ["north", [window("c")]],
]);

describe("withOpenings", () => {
  it("adds an opening to those of its wall and leaves the other walls", () => {
    const after = withOpenings(openings, "south", [window("d", 5)]);
    expect(after.get("south")?.map((o) => o.objectid)).toEqual(["a", "b", "d"]);
    expect(after.get("north")).toEqual(openings.get("north"));
  });

  it("puts an opening in place of the one with its objectid", () => {
    const after = withOpenings(openings, "south", [window("a", 7)]);
    expect(after.get("south")).toEqual([window("b", 3), window("a", 7)]);
  });

  it("gives a wall its first opening", () => {
    expect(withOpenings(new Map(), "east", [window("d")]).get("east")).toEqual([window("d")]);
  });
});

describe("withoutOpenings", () => {
  it("leaves out the openings named, in any wall", () => {
    const after = withoutOpenings(openings, ["a", "c"]);
    expect([...after]).toEqual([
      ["south", [window("b", 3)]],
      ["north", []],
    ]);
  });
});

describe("leavesAsCommitted", () => {
  const shell = (lod3: boolean): Shell3 => {
    const polygon = {
      exterior: [
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 0],
      ],
    } as const;
    return {
      solid: true,
      surfaces: [
        {
          objectid: "south",
          className: "con:WallSurface",
          lod2: [polygon],
          lod3: lod3 ? [polygon] : [],
          fillings: [],
        },
      ],
    };
  };

  it("is so without openings when none were committed", () => {
    expect(leavesAsCommitted(shell(false), new Map([["south", []]]))).toBe(true);
  });

  it("is not so with an opening, or when a committed LoD 3 shell has to end", () => {
    expect(leavesAsCommitted(shell(false), openings)).toBe(false);
    expect(leavesAsCommitted(shell(true), new Map())).toBe(false);
  });
});
