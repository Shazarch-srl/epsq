import { describe, expect, it } from "vitest";
import { transitionMapImagery } from "./map-imagery-transition.ts";
import type { Drape } from "./viewport.ts";

const old = { image: "old" } as unknown as Drape;
const coarse = { image: "coarse" } as unknown as Drape;
const detail = { image: "detail" } as unknown as Drape;
const shown = [{ id: "map", opacity: 0.5 }];
const planned = [{ layer: { id: "map" } }, { layer: { id: "map" } }];

describe("map imagery transitions", () => {
  it("keeps the previous imagery while a replacement is incomplete or fails", () => {
    expect(
      transitionMapImagery([{ id: "map", opacity: 1, drapes: [old] }], shown, planned, [
        coarse,
        undefined,
      ]),
    ).toEqual([{ id: "map", opacity: 0.5, drapes: [old] }]);
  });

  it("replaces the previous imagery when all parts are ready", () => {
    expect(
      transitionMapImagery([{ id: "map", opacity: 1, drapes: [old] }], shown, planned, [
        coarse,
        detail,
      ]),
    ).toEqual([{ id: "map", opacity: 0.5, drapes: [coarse, detail] }]);
  });

  it("shows available imagery on the first load and removes hidden layers", () => {
    expect(
      transitionMapImagery([{ id: "hidden", opacity: 1, drapes: [old] }], shown, planned, [
        coarse,
        undefined,
      ]),
    ).toEqual([{ id: "map", opacity: 0.5, drapes: [coarse] }]);
  });
});
