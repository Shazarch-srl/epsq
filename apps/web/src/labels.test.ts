import { describe, expect, it } from "vitest";
import { label, unitSymbol } from "./labels.ts";

describe("label", () => {
  it("turns qualified camel-case names into plain words", () => {
    expect(label("bldg:roofType")).toBe("Roof type");
    expect(label("bldg:Building")).toBe("Building");
    expect(label("core:lod2Solid")).toBe("Lod2 solid");
    expect(label("gen:StandLK")).toBe("Stand lk");
  });

  it("keeps names without a namespace", () => {
    expect(label("height")).toBe("Height");
  });
});

describe("unitSymbol", () => {
  it("takes the last segment of a URN or URI", () => {
    expect(unitSymbol("urn:adv:uom:m")).toBe("m");
    expect(unitSymbol("http://www.opengis.net/def/uom/UCUM/m2")).toBe("m2");
    expect(unitSymbol("m")).toBe("m");
  });
});
