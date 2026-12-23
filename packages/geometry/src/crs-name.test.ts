import { describe, expect, it } from "vitest";
import { epsgCodesOf, epsgOf, sridIn } from "./crs-name.ts";

describe("epsgOf", () => {
  it("reads EPSG codes as files and map services name them", () => {
    expect(epsgOf("EPSG:25833")).toBe(25833);
    expect(epsgOf("urn:ogc:def:crs:EPSG::25833")).toBe(25833);
    expect(epsgOf("http://www.opengis.net/def/crs/EPSG/0/3857")).toBe(3857);
    expect(epsgOf("CRS:84")).toBe(4326);
    expect(epsgOf("AUTO:42001")).toBeUndefined();
  });

  it("does not take the version of the EPSG dataset for the code", () => {
    expect(epsgOf("urn:ogc:def:crs:EPSG:6.9:25833")).toBe(25833);
    expect(epsgOf("urn:ogc:def:crs:EPSG:6.18:3:3857")).toBe(3857);
    expect(epsgOf("http://www.opengis.net/def/crs/EPSG/9.9.1/25833")).toBe(25833);
  });
});

describe("epsgCodesOf", () => {
  it("reads the plan's and the heights' code of a compound name", () => {
    expect(epsgCodesOf("urn:ogc:def:crs,crs:EPSG::25832,crs:EPSG::5783")).toEqual([25832, 5783]);
    expect(epsgCodesOf("urn:ogc:def:crs,crs:EPSG:6.12:25832,crs:EPSG:6.12:5783")).toEqual([
      25832, 5783,
    ]);
  });

  it("reads one code of a simple name, and none of a name without EPSG codes", () => {
    expect(epsgCodesOf("EPSG:5555")).toEqual([5555]);
    expect(epsgCodesOf("urn:adv:crs:ETRS89_UTM32*DE_DHHN92_NH")).toEqual([]);
  });
});

describe("sridIn", () => {
  it("finds the code in names, URNs and WKT", () => {
    expect(sridIn("EPSG:25833")).toBe(25833);
    expect(sridIn("urn:ogc:def:crs:OGC:1.3:CRS84")).toBe(4326);
    const wkt =
      'PROJCS["ETRS89 / UTM 33N",GEOGCS["ETRS89",AUTHORITY["EPSG","4258"]],AUTHORITY["EPSG","25833"]]';
    expect(sridIn(wkt)).toBe(25833);
  });

  it("names ESRI's UTM zones and WGS 84", () => {
    expect(sridIn('PROJCS["ETRS_1989_UTM_Zone_33N",GEOGCS["GCS_ETRS_1989"]]')).toBe(25833);
    expect(sridIn('PROJCS["WGS_1984_UTM_Zone_32N",GEOGCS["GCS_WGS_1984"]]')).toBe(32632);
    expect(sridIn('GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984"]]')).toBe(4326);
    expect(sridIn('PROJCS["Monte_Mario_Italy_1"]')).toBeUndefined();
  });

  it("does not guess a UTM zone's datum or hemisphere", () => {
    expect(sridIn('PROJCS["WGS_1984_UTM_Zone_33S"]')).toBe(32733);
    expect(sridIn('PROJCS["WGS_1984_UTM_Zone_33"]')).toBeUndefined();
    expect(sridIn('PROJCS["WGS_1972_UTM_Zone_33N"]')).toBeUndefined();
  });
});
