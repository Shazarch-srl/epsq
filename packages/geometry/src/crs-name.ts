/** The EPSG code a CRS is named by, in files and in what map services answer. */

/**
 * The EPSG code in a CRS name: `EPSG:25833`, an OGC URN or address, with or without the version
 * of the EPSG dataset (`urn:ogc:def:crs:EPSG:6.18:3:3857`), or CRS84. Undefined for others.
 */
export function epsgOf(name: string): number | undefined {
  const text = name.trim();
  if (/CRS:?84$/i.test(text)) return 4326;
  const match = /EPSG[:/](?:[\d.]*[:/])*(\d+)$/i.exec(text);
  return match === null ? undefined : Number(match[1]);
}

/**
 * The EPSG codes in a CRS name: one, or the plan's and the heights' when a URN puts two together
 * (`urn:ogc:def:crs,crs:EPSG::25832,crs:EPSG::5783`, OGC 07-092r3 §7.5.4). Empty for others.
 */
export function epsgCodesOf(name: string): readonly number[] {
  const parts = name.split(",crs:");
  const codes = (parts.length > 1 ? parts.slice(1) : parts).map(epsgOf);
  return codes.every((code) => code !== undefined) ? codes : [];
}

/** The EPSG code in a CRS name, or in the WKT of a .prj file; undefined when it says none. */
export function sridIn(text: string): number | undefined {
  const named = epsgOf(text);
  if (named !== undefined) return named;
  const authority = /AUTHORITY\["EPSG","(\d+)"\]\]\s*$/.exec(text);
  if (authority !== null) return Number(authority[1]);
  // ESRI's WKT in .prj files names UTM zones without a code.
  const utm = /PROJCS\["([^"]*)UTM[_ ]Zone[_ ](\d+)([NS])/i.exec(text);
  if (utm !== null) {
    const [, datum = "", zone = "", hemisphere = ""] = utm;
    const north = hemisphere.toUpperCase() === "N";
    if (/ETRS|ETRF/i.test(datum) && north) return 25800 + Number(zone);
    // WGS 72 has UTM zones of its own.
    if (/WGS[_ ]?(19)?84/i.test(datum)) return (north ? 32600 : 32700) + Number(zone);
  }
  if (/^GEOGCS\["GCS_WGS_1984"/.test(text.trim())) return 4326;
  return undefined;
}
