import {
  type ChangeSet,
  groupOperations,
  type NewFeature,
  type NewGroup,
  type Operation,
} from "@epsq/core";
import { buildBuilding, toFootprint } from "@epsq/geometry";
import { type CityDbMetadata, fromCityDbMetadata, type Registry } from "@epsq/schema";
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

function building(objectid = "new1"): NewFeature {
  const drawn = toFootprint([
    [390000, 5820000],
    [390012, 5820000],
    [390012, 5820008],
    [390000, 5820008],
  ]);
  if (!drawn.ok) throw new Error("expected a footprint");
  const built = buildBuilding({
    objectid,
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

describe("validateChangeSet on reshaped geometry", () => {
  const reshaping = (feature: NewFeature) =>
    changeSet([{ name: "reshape-feature", params: { feature } }]);
  const current = new Map([["new1", "bldg:Building"]]);

  it("checks the new geometry of a current feature like a created one", () => {
    const b = building();
    const [solid] = b.geometries;
    if (solid === undefined) throw new Error("expected a solid");
    const gap = {
      ...b,
      geometries: [
        { ...solid, geometry: { ...solid.geometry, polygons: solid.geometry.polygons.slice(1) } },
      ],
    };
    expect(validateChangeSet(registry, reshaping(building()), current)).toEqual([]);
    expect(
      validateChangeSet(registry, reshaping(gap), current).map((f) => [f.ruleId, f.objectid]),
    ).toEqual([["geometry.invalid-shell", "new1"]]);
  });

  it("tells a defect the stored version already had from one the change makes", () => {
    // A roof corner raised 30 cm: the roof is no longer planar, nor the solid closed.
    const warped = (feature: NewFeature, ids = ""): NewFeature => ({
      ...feature,
      objectid: feature.objectid,
      geometries: feature.geometries.map((g) => ({
        ...g,
        geometry: {
          ...g.geometry,
          polygons: g.geometry.polygons.map((p) => {
            if (p.objectid !== "new1-roof-1-poly") return { ...p, objectid: `${ids}${p.objectid}` };
            const [first = [0, 0, 0], ...rest] = p.exterior;
            const raised: typeof first = [first[0], first[1], first[2] + 0.3];
            // Stored with other ids and from another corner: the same polygon all the same.
            const others = rest.slice(0, -1);
            const ring =
              ids === "" ? [raised, ...others, raised] : [...others, raised, others[0] ?? raised];
            return { ...p, objectid: `${ids}${p.objectid}`, exterior: ring };
          }),
        },
      })),
      children: feature.children.map((c) => ({ ...c, feature: warped(c.feature, ids) })),
    });
    const findings = (stored: NewFeature[]) =>
      validateChangeSet(registry, reshaping(warped(building())), current, {
        profile: { ...NO_PROFILE, blocking: ["geometry.non-planar-polygon"] },
        propertiesOf: new Map(),
        stored,
      }).filter((f) => f.ruleId.startsWith("geometry"));

    const introduced = findings([building()]);
    expect(introduced.map((f) => [f.ruleId, f.objectid, f.severity])).toEqual([
      ["geometry.non-planar-polygon", "new1-roof-1", "error"],
      ["geometry.invalid-shell", "new1", "error"],
    ]);
    expect(introduced.every((f) => isBlocking(f))).toBe(true);

    const kept = findings([warped(building(), "stored-")]);
    expect(kept.map((f) => [f.objectid, f.severity, f.details.alreadyThere])).toEqual([
      ["new1-roof-1", "info", true],
      ["new1", "info", true],
    ]);
    expect(kept[0]?.message).toMatch(/^Already in the data before this change: /);
    // Not even a profile that makes the rule blocking blocks a defect the change did not make.
    const profile = { ...NO_PROFILE, blocking: ["geometry.non-planar-polygon"] };
    expect(kept.some((f) => isBlocking(f, profile))).toBe(false);
  });

  it("checks what it shapes against the terrain, telling an offset already there", () => {
    const ground = (lowest: number) =>
      new Map([["new1", { lowest, highest: lowest + 1, layer: { name: "dgm1" } }]]);
    const offsets = (cs: ChangeSet, stored: NewFeature[] = [], storedLowest = 32) =>
      validateChangeSet(registry, cs, current, {
        profile: NO_PROFILE,
        propertiesOf: new Map(),
        stored,
        ground: ground(32),
        storedGround: ground(storedLowest),
      })
        .filter((f) => f.ruleId === "geometry.ground-offset")
        .map((f) => [f.objectid, f.severity, f.details.offset, f.details.alreadyThere]);

    // The building stands at 34 m, 2 m above the terrain's lowest point along it.
    expect(offsets(creating(building()))).toEqual([["new1", "warning", 2, undefined]]);
    expect(offsets(reshaping(building()), [building()])).toEqual([["new1", "info", 2, true]]);
    // Read on another terrain before, the same height is a new offset.
    expect(offsets(reshaping(building()), [building()], 33.9)).toEqual([
      ["new1", "warning", 2, undefined],
    ]);
    // Without a terrain under it, nothing is said.
    expect(
      validateChangeSet(registry, creating(building()), current).map((f) => f.ruleId),
    ).not.toContain("geometry.ground-offset");
  });

  it("reports a reshaped feature that is no longer current", () => {
    expect(rules(reshaping(building()), new Map())).toEqual([
      ["semantic.feature-current", "new1", undefined],
    ]);
  });
});

describe("validateChangeSet on a split", () => {
  const piece = (objectid: string) => building(objectid);
  const splitting = (pieces: NewFeature[], notInherited: string[] = []) =>
    changeSet([{ name: "split-feature", params: { feature: building(), pieces, notInherited } }]);
  const current = new Map([["new1", "bldg:Building"]]);
  const profile: Profile = {
    ...NO_PROFILE,
    id: "municipal",
    version: 2,
    title: "Municipal",
    required: [{ class: "bldg:AbstractBuilding", properties: ["bldg:function"] }],
  };

  it("checks the continuing feature and each piece's geometry", () => {
    expect(validateChangeSet(registry, splitting([piece("p1")]), current)).toEqual([]);
    const p = piece("p1");
    const [solid] = p.geometries;
    if (solid === undefined) throw new Error("expected a solid");
    const polygons = solid.geometry.polygons.slice(1);
    const gap = { ...p, geometries: [{ ...solid, geometry: { ...solid.geometry, polygons } }] };
    expect(
      validateChangeSet(registry, splitting([gap]), current).map((f) => [f.ruleId, f.objectid]),
    ).toEqual([["geometry.invalid-shell", "p1"]]);
    expect(validateChangeSet(registry, splitting([piece("p1")]), new Map())).toEqual([
      expect.objectContaining({ ruleId: "semantic.feature-current", objectid: "new1" }),
    ]);
  });

  it("gives the pieces the attributes they inherit, without those the tool keeps back", () => {
    const has = new Map([["new1", new Set(["bldg:function"])]]);
    const check = (notInherited: string[]) =>
      validateChangeSet(registry, splitting([piece("p1")], notInherited), current, {
        profile,
        propertiesOf: has,
      }).map((f) => [f.ruleId, f.objectid]);
    expect(check([])).toEqual([]);
    expect(check(["bldg:function"])).toEqual([["completeness.required-property", "p1"]]);
  });
});

describe("validateChangeSet on a merge", () => {
  const merging = (merged: string[]) =>
    changeSet([{ name: "merge-features", params: { feature: building(), merged } }]);

  it("checks the merged geometry, and that every feature merged is still current", () => {
    const current = new Map([
      ["new1", "bldg:BuildingPart"],
      ["old2", "bldg:BuildingPart"],
    ]);
    expect(validateChangeSet(registry, merging(["old2"]), current)).toEqual([]);
    expect(rules(merging(["gone"]), current)).toEqual([
      ["semantic.feature-current", "gone", undefined],
    ]);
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

  it("passes a group of current and created members, and reports one no longer current", () => {
    const journal = (group: NewGroup) =>
      groupOperations(group).map((o) => ({ name: o.name, params: { ...o.params } }));
    const made = journal({ objectid: "g1", name: "Block", members: ["b1", "new1"] });
    const create = { name: "create-feature", params: { feature: building("new1") } };
    expect(rules(changeSet([create, ...made]))).toEqual([]);
    const gone = journal({ objectid: "g1", name: "Block", members: ["b1", "b9"] });
    expect(validateChangeSet(registry, changeSet(gone), classes)).toMatchObject([
      {
        ruleId: "semantic.feature-current",
        objectid: "g1",
        details: { property: "grp:groupMember", target: "b9" },
      },
    ]);
  });

  it("passes a code from its codelist on a declared property", () => {
    const cs = changeSet([
      setFunction({ type: "core:Code", value: "1000", qualifiers: { codeSpace: FUNCTION_LIST } }),
    ]);
    expect(validateChangeSet(registry, cs, classes)).toEqual([]);
  });

  it("passes codes from code spaces EPSq does not know", () => {
    const cs = changeSet([
      setFunction({
        type: "core:Code",
        value: "31001_1000",
        qualifiers: { codeSpace: "http://example.org/alkis" },
      }),
    ]);
    expect(validateChangeSet(registry, cs, classes)).toEqual([]);
  });

  it("passes a creation naming a created or current feature, and reports one that is neither", () => {
    const naming = (objectid: string) =>
      changeSet([
        {
          name: "create-feature",
          params: {
            feature: {
              ...building(),
              references: [{ property: "core:generalizesTo", objectid }],
            },
          },
        },
        { name: "create-feature", params: { feature: building("new2") } },
      ]);
    expect(rules(naming("new2"))).toEqual([]);
    expect(rules(naming("b1"))).toEqual([]);
    expect(rules(naming("gone")).map(([, objectid]) => objectid)).toEqual(["new1"]);
  });

  it("accepts a generic attribute, whatever its name", () => {
    const generic = (type: string, value: unknown) =>
      changeSet([
        {
          name: "set-property",
          params: { objectids: ["b1"], property: "gen:Survey: area", values: [{ type, value }] },
        },
      ]);
    expect(rules(generic("core:Double", 12.5))).toEqual([]);
    expect(rules(generic("core:Double", "large"))).toHaveLength(1);
  });

  it("passes a texture laid on a current surface, and reports one no longer current", () => {
    const texture = (objectid: string) => ({
      name: "texture-surface",
      params: { objectid, theme: "Facade photos", image: "3f2c8a4e-1b6d-4c1a-9e7f-0a1b2c3d4e5f" },
    });
    const walls = new Map([["wall", "con:WallSurface"]]);
    expect(rules(changeSet([texture("wall")]), walls)).toEqual([]);
    expect(rules(changeSet([texture("gone")]), walls)).toEqual([
      ["semantic.feature-current", "gone", undefined],
    ]);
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

  describe("a building with parts", () => {
    const byBuilding: Profile = {
      ...profile,
      required: [{ class: "bldg:Building", properties: ["bldg:function", "bldg:roofType"] }],
    };
    const classOf = new Map([
      ["b1", "bldg:Building"],
      ["p1", "bldg:BuildingPart"],
      ["p2", "bldg:BuildingPart"],
      ["r1", "bldg:BuildingRoom"],
    ]);
    const partsOf = new Map([
      [
        "b1",
        [
          { objectid: "p1", className: "bldg:BuildingPart", via: "bldg:buildingPart" },
          { objectid: "p2", className: "bldg:BuildingPart", via: "bldg:buildingPart" },
          { objectid: "r1", className: "bldg:BuildingRoom", via: "bldg:buildingRoom" },
        ],
      ],
    ]);
    const check = (cs: ChangeSet, has: [string, string[]][], p = byBuilding) =>
      validateChangeSet(registry, cs, classOf, {
        profile: p,
        propertiesOf: new Map(has.map(([id, names]) => [id, new Set(names)])),
        partsOf,
      }).map((f) => [f.objectid, f.details.property]);
    const storeys = (objectid: string) => ({
      name: "set-property",
      params: {
        objectids: [objectid],
        property: "bldg:storeysAboveGround",
        values: [{ type: "core:Integer", value: 5 }],
      },
    });

    it("is complete when every part has the roof type, as Berlin records it", () => {
      const has: [string, string[]][] = [
        ["b1", ["bldg:function"]],
        ["p1", ["bldg:roofType"]],
        ["p2", ["bldg:roofType"]],
      ];
      expect(check(changeSet([storeys("b1")]), has)).toEqual([]);
    });

    it("reports the part that lacks it, not the building", () => {
      const has: [string, string[]][] = [
        ["b1", ["bldg:function"]],
        ["p1", ["bldg:roofType"]],
      ];
      const findings = validateChangeSet(registry, changeSet([storeys("b1")]), classOf, {
        profile: byBuilding,
        propertiesOf: new Map(has.map(([id, names]) => [id, new Set(names)])),
        partsOf,
      });
      expect(findings.map((f) => [f.objectid, f.details.property])).toEqual([
        ["p2", "bldg:roofType"],
      ]);
      expect(findings[0]?.message).toBe(
        "Roof type is missing on this building part: the profile “Municipal” asks for it on every building, on the building or on each of its parts. Add it in the inspector.",
      );
    });

    it("checks the building when only a part is edited", () => {
      const has: [string, string[]][] = [
        ["b1", ["bldg:function"]],
        ["p1", ["bldg:roofType"]],
        ["p2", ["bldg:roofType"]],
      ];
      expect(check(changeSet([roofType("p2", [])]), has)).toEqual([["p2", "bldg:roofType"]]);
      expect(
        check(changeSet([roofType("p2", [{ type: "core:Code", value: "3100" }])]), [
          ["b1", ["bldg:function"]],
          ["p1", ["bldg:roofType"]],
        ]),
      ).toEqual([]);
    });

    it("does not let rooms stand in: a room's function is its own", () => {
      const has: [string, string[]][] = [
        ["p1", ["bldg:roofType"]],
        ["p2", ["bldg:roofType"]],
        ["r1", ["bldg:function"]],
      ];
      expect(check(changeSet([storeys("b1")]), has)).toEqual([
        ["p1", "bldg:function"],
        ["p2", "bldg:function"],
      ]);
    });

    it("reports a part once when the profile also asks it of parts themselves", () => {
      const has: [string, string[]][] = [
        ["b1", ["bldg:function"]],
        ["p1", ["bldg:roofType", "bldg:function"]],
        ["p2", ["bldg:function"]],
      ];
      expect(check(changeSet([roofType("p2", [])]), has, profile)).toEqual([
        ["p2", "bldg:roofType"],
      ]);
    });
  });

  it("asks nothing when the profile requires nothing", () => {
    expect(withProfile(changeSet([create]), NO_PROFILE)).toEqual([]);
  });
});
