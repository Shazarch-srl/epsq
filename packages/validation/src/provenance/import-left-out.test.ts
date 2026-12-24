import { CITYGML_IMPORT, type CreateFeatureParams, type LeftOut } from "@epsq/core";
import { describe, expect, it } from "vitest";
import { importLeftOut } from "./import-left-out.ts";

const imported = (
  objectid: string,
  leftOut: readonly LeftOut[],
  fileLeftOut: readonly LeftOut[] = [],
): CreateFeatureParams => ({
  feature: { objectid, className: "bldg:Building", geometries: [], children: [] },
  generator: { ...CITYGML_IMPORT, inputs: { file: "sha256:1", leftOut, fileLeftOut } },
});
const address: LeftOut = { what: "bldg:address", why: "EPSq does not write it yet", count: 1 };
const appearance: LeftOut = { what: "core:appearanceMember", why: "it is on the file", count: 2 };

const check = (...creations: CreateFeatureParams[]) => importLeftOut.check(creations, {});

describe("importLeftOut", () => {
  it("finds nothing on features imported whole or made by a tool", () => {
    const { feature } = imported("drawn", []);
    expect(check(imported("whole", []), { feature })).toEqual([]);
  });

  it("names the feature a file holds more about, as a warning", () => {
    expect(check(imported("a", [address]))).toEqual([
      expect.objectContaining({
        severity: "warning",
        objectid: "a",
        message:
          "Address (1) on a is not imported as it is: EPSq does not write it yet. Add what the model needs by hand, or accept it with a reason.",
      }),
    ]);
  });

  it("says the same content of several features once", () => {
    const findings = check(imported("a", [address]), imported("b", [{ ...address, count: 3 }]));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.objectid).toBeUndefined();
    expect(findings[0]?.details).toMatchObject({ count: 4, features: ["a", "b"] });
  });

  it("counts what the file holds beside its features once, though each creation repeats it", () => {
    const [finding, ...others] = check(
      imported("a", [], [appearance]),
      imported("b", [], [appearance]),
    );
    expect(others).toEqual([]);
    expect(finding?.details).toMatchObject({ what: "core:appearanceMember", count: 2 });
  });
});
