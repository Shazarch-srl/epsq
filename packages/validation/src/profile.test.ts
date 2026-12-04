import { type CityDbMetadata, fromCityDbMetadata, type Registry } from "@gromatica/schema";
import { describe, expect, it } from "vitest";
import fixture from "../../schema/fixtures/citydb-metadata.json" with { type: "json" };
import { parseProfile } from "./profile.ts";

const build = fromCityDbMetadata(fixture as unknown as CityDbMetadata);
if (!build.ok) throw new Error(build.problems.join("\n"));
const registry: Registry = build.registry;

const FUNCTION_LIST =
  "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_function.xml";

describe("parseProfile", () => {
  it("reads a profile whose classes, properties and code lists are registered", () => {
    const parsed = parseProfile(
      {
        id: "municipal-lod2",
        version: 3,
        title: "Municipal LoD 2",
        required: [{ class: "bldg:Building", properties: ["bldg:function", "core:name"] }],
        codeLists: { "bldg:function": FUNCTION_LIST },
        blocking: ["completeness.required-property"],
      },
      registry,
    );
    expect(parsed).toEqual({
      ok: true,
      value: {
        id: "municipal-lod2",
        version: 3,
        title: "Municipal LoD 2",
        required: [{ class: "bldg:Building", properties: ["bldg:function", "core:name"] }],
        codeLists: { "bldg:function": FUNCTION_LIST },
        blocking: ["completeness.required-property"],
      },
    });
  });

  it("defaults to no requirements, code lists or blocking rules", () => {
    const parsed = parseProfile({ id: "p", version: 1, title: "P" }, registry);
    expect(parsed.ok && parsed.value).toMatchObject({ required: [], codeLists: {}, blocking: [] });
  });

  it("reports every problem, naming what the registry does not know", () => {
    const parsed = parseProfile(
      {
        id: "",
        version: 0,
        title: "P",
        required: [
          { class: "bldg:Castle", properties: [] },
          { class: "bldg:Building", properties: ["bldg:colour"] },
          { class: "bldg:Building" },
        ],
        codeLists: { "bldg:function": "http://example.org/not-registered" },
        blocking: "all",
      },
      registry,
    );
    expect(parsed).toEqual({
      ok: false,
      error: [
        "id must be a non-empty string.",
        "version must be a whole number from 1.",
        "required: bldg:Castle is not a registered class.",
        "required: bldg:Building has no property bldg:colour.",
        "Each requirement has a class and a list of properties.",
        "codeLists: http://example.org/not-registered for bldg:function is not a registered code list.",
        "blocking must be a list of rule ids.",
      ],
    });
    expect(parseProfile([], registry).ok).toBe(false);
  });
});
