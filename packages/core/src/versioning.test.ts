import { describe, expect, it } from "vitest";
import {
  type FeatureVersionRow,
  OBJECTID_CODE_SPACE,
  toVersioning,
  VERSIONING_NAMESPACE,
  type VersioningCommit,
  versionSuffixes,
} from "./versioning.ts";

const T0 = "2014-10-08T00:00:00.000Z";
const T1 = "2026-12-03T18:35:48.234Z";
const T2 = "2026-12-03T18:37:00.422Z";

/** B1 imported, edited twice; B2 imported, removed at T2; N1 created at T1. */
const rows: FeatureVersionRow[] = [
  { id: 1, objectid: "B1", creationDate: T0, terminationDate: T1 },
  { id: 5, objectid: "B1", creationDate: T1, terminationDate: T2 },
  { id: 9, objectid: "B1", creationDate: T2 },
  { id: 2, objectid: "B2", creationDate: T0, terminationDate: T2 },
  { id: 6, objectid: "N1", creationDate: T1 },
];

const commits: VersioningCommit[] = [
  {
    id: "c2",
    intent: "Rename & remove",
    committedAt: T2,
    changes: [{ previous: 5, next: 9 }, { previous: 2 }, { previous: 50, next: 51 }],
  },
  {
    id: "c1",
    intent: "Survey",
    committedAt: T1,
    changes: [{ previous: 1, next: 5 }, { next: 6 }],
  },
];

/**
 * A building version as citydb-tool writes it: a part, and a reference to it. A part is written
 * once, by the first version exported; later versions only reference it.
 */
const building = (
  objectid: string,
  created: string,
  ended?: string,
  partWritten = false,
) => `  <cityObjectMember>
    <bldg:Building gml:id="${objectid}">
      <gml:name>${objectid}</gml:name>
      <creationDate>${created.replace(".000Z", "Z")}</creationDate>${ended === undefined ? "" : `\n      <terminationDate>${ended}</terminationDate>`}
      <boundary xlink:href="#R-${objectid}"/>${
        partWritten
          ? ""
          : `
      <boundary>
        <con:RoofSurface gml:id="R-${objectid}"><gml:Polygon gml:id="P-${objectid}"/></con:RoofSurface>
      </boundary>`
      }
      <relatedTo xlink:href="#elsewhere"/>
    </bldg:Building>
  </cityObjectMember>
`;

const document = `<?xml version="1.0"?>
<CityModel xmlns="http://www.opengis.net/citygml/3.0" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.opengis.net/citygml/3.0 core.xsd">
${building("B1", T0, T1)}${building("B1", T2, undefined, true)}${building("B1", T1, T2, true)}${building("B2", T0, T2)}${building("N1", T1)}</CityModel>
`;

const ids = (xml: string) => [...xml.matchAll(/gml:id="([^"]*)"/g)].map((m) => m[1]);
const hrefs = (xml: string) => [...xml.matchAll(/xlink:href="#([^"]*)"/g)].map((m) => m[1]);
/** The XML of the element with this gml:id. */
const element = (xml: string, id: string) => {
  const start = xml.indexOf(`gml:id="${id}"`);
  const name = /<([\w:]+)\s[^<]*$/.exec(xml.slice(0, start))?.[1] ?? "";
  return xml.slice(start, xml.indexOf(`</${name}>`, start));
};

describe("versionSuffixes", () => {
  it("keeps the current version's id and numbers terminated ones in creation order", () => {
    expect(versionSuffixes(rows)).toEqual(
      new Map([
        [1, "_t1"],
        [5, "_t2"],
        [9, ""],
        [2, "_t1"],
        [6, ""],
      ]),
    );
  });

  it("orders versions created at the same time by row id", () => {
    const same = versionSuffixes([
      { id: 4, objectid: "X", creationDate: T0, terminationDate: T1 },
      { id: 3, objectid: "X", creationDate: T0, terminationDate: T1 },
    ]);
    expect([same.get(3), same.get(4)]).toEqual(["_t1", "_t2"]);
  });
});

describe("toVersioning", () => {
  const out = toVersioning(document, rows, commits);

  it("gives every version, and every part of it, an id of its own", () => {
    const all = ids(out);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toEqual(
      expect.arrayContaining(["B1_t1", "R-B1_t1", "P-B1_t1", "B1_t2", "B1", "B2_t1", "R-B2_t1"]),
    );
    expect(all).toEqual(expect.arrayContaining(["N1", "R-N1", "P-N1"]));
  });

  it("resolves every local reference, and leaves references to other features alone", () => {
    const defined = new Set(ids(out));
    expect(new Set(hrefs(out).filter((h) => !defined.has(h)))).toEqual(new Set(["elsewhere"]));
    expect(element(out, "B1_t1")).toContain('<boundary xlink:href="#R-B1_t1"/>');
    // Later versions reference the part where citydb-tool wrote it.
    expect(element(out, "B1_t2")).toContain('<boundary xlink:href="#R-B1_t1"/>');
    expect(element(out, "B1")).toContain('<boundary xlink:href="#R-B1_t1"/>');
  });

  it("tells apart versions created at the same time by when they ended", () => {
    const twins: FeatureVersionRow[] = [
      { id: 1, objectid: "B2", creationDate: T0, terminationDate: T1 },
      { id: 2, objectid: "B2", creationDate: T0 },
    ];
    const twice = document.replace(
      building("B2", T0, T2),
      building("B2", T0, T1) + building("B2", T0),
    );
    const out = toVersioning(twice, twins, []);
    expect(ids(out).filter((id) => id?.startsWith("B2"))).toEqual(["B2_t1", "B2"]);
  });

  it("shares the objectid as gml:identifier, before the names", () => {
    for (const id of ["B1_t1", "B1_t2", "B1"]) {
      expect(element(out, id)).toMatch(
        new RegExp(
          `^gml:id="${id}">\\s*<gml:identifier codeSpace="${OBJECTID_CODE_SPACE}">B1</gml:identifier>\\s*<gml:name>`,
        ),
      );
    }
    expect(out.match(/<gml:identifier/g)).toHaveLength(5);
  });

  it("makes a Version of the imported data and one per commit, in commit order", () => {
    expect(element(out, "version-initial")).not.toContain("creationDate");
    expect(hrefs(element(out, "version-initial"))).toEqual(["B1_t1", "B2_t1"]);
    expect(hrefs(element(out, "version-c1"))).toEqual(["B1_t2", "B2_t1", "N1"]);
    expect(element(out, "version-c1")).toContain(`<creationDate>${T1}</creationDate>`);
    expect(hrefs(element(out, "version-c2"))).toEqual(["B1", "N1"]);
    expect(out.indexOf('gml:id="version-c1"')).toBeLessThan(out.indexOf('gml:id="version-c2"'));
  });

  it("links the Versions with transitions whose transactions come from the ledger", () => {
    const first = element(out, "transition-c1");
    expect(first).toContain("<vers:reason>Survey</vers:reason>");
    expect(first).toContain("<vers:clonePredecessor>false</vers:clonePredecessor>");
    expect(first).toContain("<vers:type>historicalSuccession</vers:type>");
    expect(hrefs(first)).toEqual(["version-initial", "version-c1", "B1_t1", "B1_t2", "N1"]);
    expect(
      [...first.matchAll(/<vers:type>(\w+)<\/vers:type>\s*<vers:(\w+)/g)].map((m) => [m[1], m[2]]),
    ).toEqual([
      ["historicalSuccession", "from"],
      ["replace", "oldFeature"],
      ["insert", "newFeature"],
    ]);
    const second = element(out, "transition-c2");
    expect(second).toContain("<vers:reason>Rename &amp; remove</vers:reason>");
    expect(hrefs(second)).toEqual(["version-c1", "version-c2", "B1_t2", "B1", "B2_t1"]);
    expect(second).toMatch(
      /<vers:type>delete<\/vers:type>\s*<vers:oldFeature xlink:href="#B2_t1"\/>\s*<\/vers:Transaction>/,
    );
  });

  it("puts the members inside the CityModel and declares the Versioning schema", () => {
    expect(out.trimEnd().endsWith("</versionTransitionMember>\n</CityModel>")).toBe(true);
    expect(out).toContain(`xmlns:vers="${VERSIONING_NAMESPACE}"`);
    expect(out).toContain(
      `core.xsd ${VERSIONING_NAMESPACE} https://schemas.opengis.net/citygml/versioning/3.0/versioning.xsd"`,
    );
  });

  it("references only the versions the export holds", () => {
    const partial = toVersioning(document.replace(building("N1", T1), ""), rows, commits);
    expect(hrefs(element(partial, "version-c1"))).toEqual(["B1_t2", "B2_t1"]);
    expect(element(partial, "transition-c1")).toMatch(
      /<vers:type>insert<\/vers:type>\s*<\/vers:Transaction>/,
    );
  });

  it("uses the CityModel's prefix for core members", () => {
    const prefixed = document
      .replace(/<CityModel xmlns=/, "<core:CityModel xmlns:core=")
      .replace("</CityModel>", "</core:CityModel>")
      .replace(/cityObjectMember>/g, "core:cityObjectMember>")
      .replace(
        /<creationDate>([^<]*)<\/creationDate>/g,
        "<core:creationDate>$1</core:creationDate>",
      );
    const out = toVersioning(prefixed, rows, commits);
    expect(ids(out)).toContain("B1_t1");
    expect(out).toContain("<core:versionMember>");
    expect(out).toContain("</core:versionTransitionMember>\n</core:CityModel>");
  });

  it("makes the current data the only Version when nothing was committed", () => {
    const out = toVersioning(document, rows, []);
    expect(hrefs(element(out, "version-initial"))).toEqual(["B1", "N1"]);
    expect(out).not.toContain("VersionTransition");
  });
});
