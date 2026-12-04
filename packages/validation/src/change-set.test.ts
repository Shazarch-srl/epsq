import type { ChangeSet, NewFeature, Operation } from "@gromatica/core";
import { buildBuilding, toFootprint } from "@gromatica/geometry";
import { type CityDbMetadata, fromCityDbMetadata, type Registry } from "@gromatica/schema";
import { describe, expect, it } from "vitest";
import fixture from "../../schema/fixtures/citydb-metadata.json" with { type: "json" };
import { isBlocking, isWaivable, validateChangeSet } from "./change-set.ts";
import { NO_PROFILE, type Profile } from "./profile.ts";

const build = fromCityDbMetadata(fixture as unknown as CityDbMetadata);
if (!build.ok) throw new Error(build.problems.join("\n"));
const registry: Registry = build.registry;

const FUNCTION_LIST =
  "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_function.xml";

function changeSet(
  operations: Pick<Operation, "name" | "params">[],
  sourceIds = ["s1"],
): ChangeSet {
  return {
    id: "cs1",
    intent: "Fix functions",
    authorId: "p1",
    status: "draft",
    sourceIds,
    createdAt: "2026-12-03T10:00:00.000Z",
    operations: operations.map((o, i) => ({
      ...o,
      seq: i + 1,
      agentId: "p1",
      at: "2026-12-03T10:00:00.000Z",
    })),
  };
}

const setFunction = (value: unknown, objectids = ["b1"]) => ({
  name: "set-property",
  params: { objectids, property: "bldg:function", values: [value] },
});
const classes = new Map([["b1", "bldg:Building"]]);
const rules = (cs: ChangeSet, classOf = classes) =>
  validateChangeSet(registry, cs, classOf).map((f) => [f.ruleId, f.objectid, f.details.problem]);

function building(): NewFeature {
  const drawn = toFootprint([
    [390000, 5820000],
    [390012, 5820000],
    [390012, 5820008],
    [390000, 5820008],
  ]);
  if (!drawn.ok) throw new Error("expected a footprint");
  const built = buildBuilding({
    objectid: "new1",
    footprint: drawn.footprint,
    baseHeight: 34,
    eavesHeight: 6,
    lod: 2,
    roof: { type: "gable", ridgeHeight: 10 },
  });
  if (!built.ok) throw new Error("expected a building");
  return built.feature;
}
const creating = (feature: NewFeature) =>
  changeSet([{ name: "create-feature", params: { feature } }]);
const codes = (cs: ChangeSet) =>
  validateChangeSet(registry, cs, new Map()).map((f) => [
    f.ruleId,
    f.objectid,
    f.details.val3dityCode,
  ]);

describe("validateChangeSet on created geometry", () => {
  it("finds nothing wrong with what the building tool makes", () => {
    expect(codes(creating(building()))).toEqual([]);
  });

  it("reports a gap in the solid on the building", () => {
    const b = building();
    const [solid] = b.geometries;
    if (solid === undefined) throw new Error("expected a solid");
    const gap = {
      ...b,
      geometries: [
        { ...solid, geometry: { ...solid.geometry, polygons: solid.geometry.polygons.slice(1) } },
      ],
    };
    expect(codes(creating(gap))).toEqual([["geometry.invalid-shell", "new1", 302]]);
  });

  it("reports a broken polygon once, on the surface that owns it", () => {
    const b = building();
    const doubled = (feature: NewFeature): NewFeature => ({
      ...feature,
      geometries: feature.geometries.map((g) => ({
        ...g,
        geometry: {
          ...g.geometry,
          polygons: g.geometry.polygons.map((p) =>
            p.objectid === "new1-roof-1-poly"
              ? { ...p, exterior: [p.exterior[0], ...p.exterior] as typeof p.exterior }
              : p,
          ),
        },
      })),
      children: feature.children.map((c) => ({ ...c, feature: doubled(c.feature) })),
    });
    expect(codes(creating(doubled(b)))).toEqual([["geometry.invalid-ring", "new1-roof-1", 102]]);
  });
});

describe("validateChangeSet", () => {
  it("checks edits on a feature the change set creates against its new class", () => {
    const create = {
      name: "create-feature",
      params: {
        feature: { objectid: "new1", className: "bldg:Building", geometries: [], children: [] },
      },
    };
    const code = (value: string) => ({
      type: "core:Code",
      value,
      qualifiers: { codeSpace: FUNCTION_LIST },
    });
    expect(rules(changeSet([create, setFunction(code("1000"), ["new1"])]), new Map())).toEqual([]);
    expect(rules(changeSet([create, setFunction(code("99999"), ["new1"])]), new Map())).toEqual([
      ["semantic.codelist-value", "new1", undefined],
    ]);
  });

  it("passes a code from its codelist on a declared property", () => {
    const cs = changeSet([
      setFunction({ type: "core:Code", value: "1000", qualifiers: { codeSpace: FUNCTION_LIST } }),
    ]);
    expect(validateChangeSet(registry, cs, classes)).toEqual([]);
  });

  it("passes codes from code spaces Gromatica does not know", () => {
    const cs = changeSet([
      setFunction({
        type: "core:Code",
        value: "31001_1000",
        qualifiers: { codeSpace: "http://example.org/alkis" },
      }),
    ]);
    expect(validateChangeSet(registry, cs, classes)).toEqual([]);
  });

  it("requires a source, and a missing one cannot be waived", () => {
    const cs = changeSet([setFunction({ type: "core:Code", value: "1000" })], []);
    expect(rules(cs)).toEqual([["provenance.change-set-source", undefined, undefined]]);
    expect(validateChangeSet(registry, cs, classes).some(isWaivable)).toBe(false);
  });

  it("reports a code missing from its codelist", () => {
    const cs = changeSet([
      setFunction({ type: "core:Code", value: "4242", qualifiers: { codeSpace: FUNCTION_LIST } }),
    ]);
    const findings = validateChangeSet(registry, cs, classes);
    expect(findings).toMatchObject([
      {
        ruleId: "semantic.codelist-value",
        objectid: "b1",
        severity: "error",
        details: { code: "4242" },
      },
    ]);
    expect(findings.every((f) => isBlocking(f))).toBe(true);
    expect(findings.every(isWaivable)).toBe(true);
  });

  it("reports values that do not fit the property, and unknown properties", () => {
    const cs = changeSet([
      setFunction({ type: "core:Code", value: 7 }),
      { name: "set-property", params: { objectids: ["b1"], property: "bldg:colour", values: [] } },
    ]);
    expect(rules(cs)).toEqual([
      ["semantic.property-value", "b1", "invalid-value"],
      ["semantic.property-value", "b1", "unknown-property"],
    ]);
  });

  it("judges only the final value of each property", () => {
    const cs = changeSet([
      setFunction({ type: "core:Code", value: 7 }),
      setFunction({ type: "core:Code", value: "1000" }),
    ]);
    expect(validateChangeSet(registry, cs, classes)).toEqual([]);
  });

  it("reports features that are no longer current", () => {
    const cs = changeSet([setFunction({ type: "core:Code", value: "1000" }, ["b1", "gone"])]);
    expect(rules(cs)).toEqual([["semantic.feature-current", "gone", undefined]]);
  });
});

describe("validateChangeSet with a profile", () => {
  const profile: Profile = {
    ...NO_PROFILE,
    id: "municipal",
    version: 2,
    title: "Municipal",
    required: [{ class: "bldg:AbstractBuilding", properties: ["bldg:function", "bldg:roofType"] }],
    codeLists: { "bldg:function": FUNCTION_LIST },
  };
  const withProfile = (cs: ChangeSet, p: Profile, propertiesOf = new Map<string, Set<string>>()) =>
    validateChangeSet(registry, cs, classes, { profile: p, propertiesOf });
  const create = {
    name: "create-feature",
    params: {
      feature: { objectid: "new1", className: "bldg:Building", geometries: [], children: [] },
    },
  };
  const roofType = (objectid: string, values: unknown[]) => ({
    name: "set-property",
    params: { objectids: [objectid], property: "bldg:roofType", values },
  });

  it("checks codes without a code space against the list the profile binds", () => {
    const cs = changeSet([setFunction({ type: "core:Code", value: "99999" })]);
    const has = new Map([["b1", new Set(["bldg:roofType"])]]);
    expect(withProfile(cs, profile, has)).toMatchObject([
      { ruleId: "semantic.codelist-value", details: { code: "99999", codeSpace: FUNCTION_LIST } },
    ]);
    expect(
      withProfile(changeSet([setFunction({ type: "core:Code", value: "1000" })]), profile, has),
    ).toEqual([]);
    expect(validateChangeSet(registry, cs, classes)).toEqual([]);
  });

  it("warns about required properties a created feature lacks, inherited requirements included", () => {
    const findings = withProfile(
      changeSet([create, setFunction({ type: "core:Code", value: "1000" }, ["new1"])]),
      profile,
    );
    expect(findings).toMatchObject([
      {
        ruleId: "completeness.required-property",
        objectid: "new1",
        severity: "warning",
        details: { property: "bldg:roofType", profile: "municipal@2" },
      },
    ]);
    expect(findings[0]?.message).toBe(
      "Roof type is missing: the profile “Municipal” asks for it on every building. Add it in the inspector.",
    );
    expect(findings.some((f) => isBlocking(f, profile))).toBe(false);
    const strict = { ...profile, blocking: ["completeness.required-property"] };
    expect(findings.every((f) => isBlocking(f, strict))).toBe(true);
  });

  it("judges edited features by their current properties and the change set's edits", () => {
    const has = new Map([["b1", new Set(["bldg:function", "bldg:roofType"])]]);
    expect(
      withProfile(
        changeSet([roofType("b1", [{ type: "core:Code", value: "1000" }])]),
        profile,
        has,
      ),
    ).toEqual([]);
    expect(withProfile(changeSet([roofType("b1", [])]), profile, has)).toMatchObject([
      {
        ruleId: "completeness.required-property",
        objectid: "b1",
        details: { property: "bldg:roofType" },
      },
    ]);
    expect(
      withProfile(changeSet([roofType("b1", [{ type: "core:Code", value: "1000" }])]), profile),
    ).toMatchObject([
      { ruleId: "completeness.required-property", details: { property: "bldg:function" } },
    ]);
  });

  it("asks nothing when the profile requires nothing", () => {
    expect(withProfile(changeSet([create]), NO_PROFILE)).toEqual([]);
  });
});
