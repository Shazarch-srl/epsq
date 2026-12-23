import { readFileSync } from "node:fs";
import { featureObjectids, type NewFeature } from "@epsq/core";
import { type CityDbMetadata, fromCityDbMetadata } from "@epsq/schema";
import { describe, expect, it } from "vitest";
import metadata from "../../schema/fixtures/citydb-metadata.json" with { type: "json" };
import { type CityGmlFile, readCityGml, withKnownReferences } from "./file.ts";

const built = fromCityDbMetadata(metadata as unknown as CityDbMetadata);
if (!built.ok) throw new Error(built.problems.join("\n"));
const { registry } = built;

const twoHouses = readFileSync(new URL("../fixtures/two-houses.gml", import.meta.url), "utf8");

const read = (gml: string) => {
  let ids = 0;
  return readCityGml(new TextEncoder().encode(gml), registry, () => `new-${++ids}`);
};
const fileOf = (gml: string): CityGmlFile => {
  const result = read(gml);
  if (!result.ok) throw new Error(result.why);
  return result.file;
};
const why = (gml: string) => {
  const result = read(gml);
  return result.ok ? undefined : result.why;
};
/** Two houses with one passage of the file changed. */
const changed = (from: string | RegExp, to: string) => {
  const gml = twoHouses.replace(from, to);
  if (gml === twoHouses) throw new Error(`The fixture has no ${from}`);
  return fileOf(gml);
};
const house = (file: CityGmlFile, at = 0) => {
  const found = file.features[at];
  if (found === undefined) throw new Error("no such house");
  return found;
};
const find = (feature: NewFeature, objectid: string): NewFeature | undefined =>
  feature.objectid === objectid
    ? feature
    : feature.children.map((c) => find(c.feature, objectid)).find((f) => f !== undefined);
const valuesOf = (file: CityGmlFile, property: string, objectid = "house-1") =>
  file.features
    .flatMap((f) => f.values)
    .find((v) => v.objectid === objectid && v.property === property)?.values;
const reasonFor = (file: CityGmlFile, what: string, at = 0) =>
  house(file, at).leftOut.find((l) => l.what === what)?.why;

describe("a CityGML 3.0 file", () => {
  const file = fileOf(twoHouses);

  it("gives its name, its CRS and its top-level features", () => {
    expect(file).toMatchObject({ name: "Two houses", crs: "urn:ogc:def:crs:EPSG::25833" });
    expect(file.features.map((f) => [f.feature.className, f.feature.objectid, f.name])).toEqual([
      ["bldg:Building", "house-1", "First house"],
      ["bldg:Building", "house-2", "Second house"],
    ]);
    expect(file.features.every((f) => f.problem === undefined)).toBe(true);
  });

  it("keeps the features inside a feature, under their properties and with their ids", () => {
    const { feature } = house(file);
    expect(feature.children.map((c) => [c.property, c.feature.objectid])).toEqual([
      ["core:boundary", "h1-ground"],
      ["core:boundary", "h1-south"],
      ["core:boundary", "h1-east"],
      ["core:boundary", "h1-north"],
      ["core:boundary", "h1-west"],
      ["core:boundary", "h1-roof"],
      ["bldg:buildingSubdivision", "h1-storey"],
      ["bldg:buildingRoom", "h1-room"],
    ]);
  });

  it("keeps coordinates as written, and a solid's surfaces shared with the boundary", () => {
    const { feature } = house(file);
    const [solid] = feature.geometries;
    const roof = find(feature, "h1-roof")?.geometries[0];
    expect(solid).toMatchObject({ property: "core:lod2Solid", lod: "2" });
    expect(solid?.geometry).toMatchObject({ type: "Solid", objectid: "h1-solid" });
    expect(solid?.geometry.polygons).toHaveLength(6);
    expect(solid?.geometry.polygons.at(-1)).toEqual(roof?.geometry.polygons[0]);
    expect(roof?.geometry.polygons[0]?.exterior[0]).toEqual([393300, 5819750, 40]);
  });

  it("turns over a surface used from behind, as a surface of its own, and says so", () => {
    const { feature } = house(file);
    const ground = find(feature, "h1-ground")?.geometries[0]?.geometry.polygons[0];
    const floor = find(feature, "h1-room")?.geometries[0]?.geometry.polygons[0];
    expect(floor?.exterior).toEqual(ground?.exterior.toReversed());
    expect(floor?.objectid).not.toBe(ground?.objectid);
    expect(reasonFor(file, "gml:OrientableSurface")).toMatch(/turned over/);
  });

  it("reads values with their code space, unit and parts", () => {
    expect(valuesOf(file, "bldg:function")).toEqual([
      {
        type: "core:Code",
        value: "1000",
        qualifiers: { codeSpace: "http://example.org/functions" },
      },
    ]);
    expect(valuesOf(file, "bldg:storeysAboveGround")).toEqual([{ type: "core:Integer", value: 2 }]);
    expect(valuesOf(file, "con:height")?.[0]).toMatchObject({
      type: "con:Height",
      children: [
        { name: "con:highReference", value: "highestRoofEdge" },
        { name: "con:lowReference", value: "lowestGroundPoint" },
        { name: "con:status", value: "measured" },
        { name: "con:value", value: 6, qualifiers: { uom: "m" } },
      ],
    });
    expect(valuesOf(file, "core:externalReference")).toEqual([
      {
        type: "core:ExternalReference",
        children: [
          { name: "core:targetResource", type: "core:URI", value: "urn:example:cadastre:1" },
        ],
        qualifiers: { informationSystem: "http://example.org/cadastre" },
      },
    ]);
    expect(valuesOf(file, "core:name", "h1-south")?.[0]?.value).toBe("South wall");
  });

  it("reads generic attributes under the names the file gives them", () => {
    expect(valuesOf(file, "gen:Survey: campaign")).toEqual([
      { type: "core:String", value: "2014-07-28" },
    ]);
    expect(valuesOf(file, "gen:PlannedArea")).toEqual([
      { type: "core:Measure", value: 120.5, qualifiers: { uom: "m2" } },
    ]);
  });

  it("keeps a link to a feature of the file, and says which link leads nowhere", () => {
    const storey = find(house(file).feature, "h1-storey");
    expect(storey?.references).toEqual([{ property: "bldg:buildingRoom", objectid: "h1-room" }]);
    expect(house(file).leftOut).toContainEqual({
      what: "bldg:buildingRoom",
      why: "it links to no feature of the file",
      count: 1,
      objectid: "h1-storey",
    });
  });

  it("lists what EPSq does not keep, on the features and on the file", () => {
    expect(reasonFor(file, "core:creationDate")).toMatch(/committed/);
    expect(reasonFor(file, "bldg:address")).toMatch(/not write it yet/);
    expect(file.leftOut.map((l) => l.what)).toEqual(["core:appearanceMember"]);
    expect(house(file, 1).leftOut).toEqual([]);
  });
});

describe("content a file has and EPSq does not keep", () => {
  it("lists a class and a property the database does not have", () => {
    const file = changed(
      "<bldg:storeysAboveGround>2</bldg:storeysAboveGround>",
      '<x:heritage xmlns:x="http://example.org/ade">yes</x:heritage><boundary><x:Dome xmlns:x="http://example.org/ade"/></boundary>',
    );
    expect(reasonFor(file, "heritage (http://example.org/ade)")).toMatch(/no such property/);
    expect(reasonFor(file, "Dome (http://example.org/ade)")).toMatch(/no such class/);
  });

  it("lists a value that does not fit its type, and one with a mark the database lacks", () => {
    const text = changed(">2</bldg:storeys", ">two</bldg:storeys");
    expect(reasonFor(text, "bldg:storeysAboveGround")).toMatch(/does not fit/);
    const marked = changed(
      "<bldg:storeysAboveGround>",
      '<bldg:storeysAboveGround certainty="low">',
    );
    expect(reasonFor(marked, "bldg:storeysAboveGround")).toMatch(/“certainty”/);
  });

  it("lists a set of generic attributes", () => {
    const file = changed(
      /<gen:StringAttribute>[\s\S]*?<\/gen:StringAttribute>/,
      "<gen:GenericAttributeSet><gen:name>Plan</gen:name></gen:GenericAttributeSet>",
    );
    expect(reasonFor(file, "gen:Plan")).toMatch(/one value/);
  });

  it("lists a geometry in another CRS, without heights or of another kind", () => {
    const surface = '<gml:MultiSurface gml:id="h2-ms"';
    const foreign = changed(surface, `${surface} srsName="EPSG:4326"`);
    expect(reasonFor(foreign, "core:lod0MultiSurface", 1)).toMatch(/another CRS.*EPSG:4326/);
    const flat = changed(surface, `${surface} srsDimension="2"`);
    expect(reasonFor(flat, "core:lod0MultiSurface", 1)).toMatch(/no heights/);
    const curve = changed(
      '<gml:Polygon gml:id="h2-p">',
      '<gml:TriangulatedSurface/><gml:Polygon gml:id="h2-p">',
    );
    expect(reasonFor(curve, "core:lod0MultiSurface", 1)).toMatch(/gml:TriangulatedSurface/);
    expect(house(curve, 1).feature.geometries).toEqual([]);
  });

  it("leaves out a polygon with an open outline and keeps the rest of its geometry", () => {
    const file = changed(
      '<gml:surfaceMember xlink:href="#h1-roof-p"/>',
      '<gml:surfaceMember><gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>0 0 0 1 0 0 1 1 0 0 1 0</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></gml:surfaceMember><gml:surfaceMember xlink:href="#h1-roof-p"/>',
    );
    expect(house(file).feature.geometries[0]?.geometry.polygons).toHaveLength(6);
    expect(reasonFor(file, "gml:Polygon")).toMatch(/open/);
  });
});

describe("a feature that cannot be imported", () => {
  it("is one whose identifier the file repeats", () => {
    const file = changed('gml:id="house-2"', 'gml:id="h1-room"');
    expect(file.features.map((f) => f.problem)).toEqual([
      "The file has more than one h1-room.",
      "The file has more than one h1-room.",
    ]);
  });

  it("is an earlier version, which would come back as current", () => {
    const file = changed(
      "</creationDate>",
      "</creationDate><terminationDate>2020-01-01T00:00:00</terminationDate>",
    );
    expect(house(file).problem).toBe("It is an earlier version, ended on 2020-01-01T00:00:00.");
  });
});

describe("a file that is no CityGML 3.0", () => {
  it("is refused with what it is", () => {
    expect(why('{"type":"FeatureCollection"}')).toMatch(/not well-formed XML/);
    expect(why("<a><b></a>")).toMatch(/not well-formed XML/);
    expect(why('<gpx xmlns="http://www.topografix.com/GPX/1/1"/>')).toMatch(/holds a gpx/);
    expect(why(twoHouses.replaceAll("/3.0", "/2.0"))).toMatch(/CityGML 2\.0.*citydb-tool/);
  });

  it("does not follow entities a document type defines", () => {
    const gml = twoHouses
      .replace(
        "<CityModel",
        '<!DOCTYPE CityModel [<!ENTITY x SYSTEM "file:///etc/hosts">]><CityModel',
      )
      .replace("First house", "&x;");
    expect(why(gml)).toMatch(/not well-formed XML/);
  });
});

describe("withKnownReferences", () => {
  it("drops links to features that are not imported, and lists them", () => {
    const file = changed(
      '<bldg:buildingRoom xlink:href="#h1-room"/>',
      '<generalizesTo xlink:href="#house-2"/>',
    );
    const [first] = file.features;
    if (first === undefined) throw new Error("no house");
    expect(find(first.feature, "h1-storey")?.references).toEqual([
      { property: "core:generalizesTo", objectid: "house-2" },
    ]);
    const alone = withKnownReferences(registry, [first], new Set(featureObjectids(first.feature)));
    expect(find(alone[0]?.feature as NewFeature, "h1-storey")?.references).toBeUndefined();
    expect(alone[0]?.leftOut).toContainEqual({
      what: "core:generalizesTo",
      why: "it links to a feature that is not imported",
      count: 1,
      objectid: "h1-storey",
    });
  });
});
