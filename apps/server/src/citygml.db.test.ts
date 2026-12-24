/**
 * A CityGML 3.0 file becomes a sourced draft against the dev 3DCityDB (roadmap R14, ADR-0038):
 * what it holds is written as the file gives it, and what cannot be is refused or reported.
 * Rolled back afterwards. Run with `pnpm test:db`; the last cases also need the OGC examples
 * (`pnpm compat:load ogc-examples` downloads them).
 */
import { existsSync, readFileSync } from "node:fs";
import { type FileFeature, readCityGml } from "@epsq/citygml";
import type { NewFeature } from "@epsq/core";
import { crsParts, currentAmong, getFeature, loadRegistry, readGeometryTree } from "@epsq/db";
import type { GeometryTree } from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { createEditing, type Editing } from "./editing.ts";
import type { ReadStore } from "./reads.ts";
import { savepointTransact } from "./transaction.ts";

const configured = process.env.PGHOST !== undefined;
const fixture = new URL("../../../packages/citygml/fixtures/two-houses.gml", import.meta.url);
const twoHouses = readFileSync(fixture, "utf8");
const exampleFolder = new URL("../../../cases/ogc-examples/.cache/", import.meta.url);
const examples = [
  "Building_CityGML3.0_LOD2_with_several_attributes.gml",
  "BuildingUnits_Storeys_xlink.gml",
  "FZK-Haus_CityGML3.0_LOD3_with_interior.gml",
  "Opera-Lyon_CityGML3.0_LOD2_with_xAL3_FreeText.gml",
];
const PERSON = "Gita Gml";

interface Inspection {
  readonly crsMatch: string;
  readonly features: readonly { objectid: string; problem?: string; contains: number }[];
  readonly leftOut: readonly { what: string; count: number }[];
}
interface Drafted {
  readonly changeSet: { id: string; status: string; operations: { name: string }[] };
  readonly findings: readonly { ruleId: string; severity: string; message: string }[];
  readonly created: readonly string[];
}

describe.skipIf(!configured)("a CityGML file becomes a sourced draft", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  let registry: Registry;
  let editing: Editing;
  let app: ReturnType<typeof createApp>;
  let ids = 0;
  let suffix = 0;

  beforeAll(async () => {
    pool = new pg.Pool();
    tx = await pool.connect();
    registry = await loadRegistry(tx);
    editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      newId: () => `00000000-0000-4000-8014-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 23, 12, 0, ids)),
    });
    const store = {
      registry,
      srid: 25833,
      profile: NO_PROFILE,
      crsParts: (srid) => crsParts(tx, srid),
      currentAmong: (objectids) => currentAmong(tx, objectids),
    } as Partial<ReadStore> as ReadStore;
    const newId = () => `gml-test-${++suffix}`;
    app = createApp({ version: "test", store, editing, person: PERSON, newId });
  });
  // Each case starts from the model without the others' imports.
  beforeEach(async () => {
    await tx.query("rollback");
    await tx.query("begin");
  });
  afterAll(async () => {
    await tx?.query("rollback");
    tx?.release();
    await pool?.end();
  });

  const send = (path: string, gml: string, fields: Record<string, string> = {}) => {
    const body = new FormData();
    body.set("file", new File([gml], "two-houses.gml"));
    for (const [k, v] of Object.entries(fields)) body.set(k, v);
    return app.request(path, { method: "POST", body });
  };
  const inspect = async (gml: string) =>
    (await (await send("/imports/citygml/inspect", gml)).json()) as Inspection;
  const draft = async (gml: string, mapping: object = {}) => {
    const response = await send("/imports/citygml", gml, { mapping: JSON.stringify(mapping) });
    const answer = await response.json();
    if (response.status !== 200) throw new Error(JSON.stringify(answer));
    return answer as Drafted;
  };
  const commit = async (drafted: Drafted) => {
    const committed = await editing.commit(PERSON, drafted.changeSet.id);
    if (!committed.ok) throw new Error(`${committed.error} ${JSON.stringify(committed.details)}`);
    return new Map(committed.value.created.map((c) => [c.objectid, c.id]));
  };

  /** What a feature of the file and its committed version both say, compared. */
  const expectAsInFile = async (file: FileFeature, rows: ReadonlyMap<string, number>) => {
    const stored = await readGeometryTree(tx, file.feature.objectid);
    if (stored === undefined) throw new Error("the feature was not committed");
    const shapes = shapesOf(stored);
    for (const [objectid, geometries] of shapesOf(file.feature)) {
      expect(shapes.get(objectid), objectid).toEqual(geometries);
    }
    for (const { objectid, property, values } of file.values) {
      const feature = await getFeature(tx, registry, rows.get(objectid) as number);
      const read = feature?.properties.filter((p) => p.name === property) ?? [];
      expect(read.map((p) => textOf(p.value))).toEqual(values.map((v) => textOf(v.value)));
      const parts = values.flatMap((v) => (v.children ?? []).map((c) => textOf(c.value)));
      expect(read.flatMap((p) => p.children.map((c) => textOf(c.value)))).toEqual(
        expect.arrayContaining(parts),
      );
    }
  };

  it("writes the features, their attributes, links and geometry as the file gives them", async () => {
    const inspected = await inspect(twoHouses);
    expect(inspected.crsMatch).toBe("same");
    expect(inspected.features.map((f) => [f.objectid, f.contains, f.problem])).toEqual([
      ["house-1", 8, undefined],
      ["house-2", 0, undefined],
    ]);

    const drafted = await draft(twoHouses);
    expect(drafted.changeSet.status).toBe("validated");
    // The review says what the file holds and the draft does not.
    const left = drafted.findings.filter((f) => f.ruleId === "provenance.import-left-out");
    expect(left.map((f) => f.message.split(" (")[0]).toSorted()).toEqual([
      "Address",
      "Appearance member",
      "Building room",
      "Creation date",
      "Orientable surface",
    ]);

    const rows = await commit(drafted);
    const read = readCityGml(readFileSync(fixture), registry, () => "unnamed");
    if (!read.ok) throw new Error(read.why);
    const [house] = read.file.features;
    if (house === undefined) throw new Error("the fixture has no house");
    await expectAsInFile(named(house), rows);
    // The storey names the room its building contains, as citydb-tool imports such a link.
    const { rows: links } = await tx.query(
      `select p.val_feature_id::int as room, p.val_relation_type as relation
         from citydb.property p where p.feature_id = $1 and p.name = 'buildingRoom'`,
      [rows.get("h1-storey")],
    );
    expect(links).toEqual([{ room: rows.get("h1-room"), relation: 1 }]);

    const { rows: sources } = await tx.query(
      `select s.title, s.kind, s.crs, s.checksum from epsq.change_set_source cs
         join epsq.source s on s.id = cs.source_id where cs.change_set_id = $1`,
      [drafted.changeSet.id],
    );
    expect(sources).toEqual([
      {
        title: "two-houses.gml (Two houses)",
        kind: "dataset",
        crs: "EPSG:25833",
        checksum: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      },
    ]);
    const history = await editing.history("house-1");
    if (!history.ok) throw new Error(history.error);
    expect(history.value[0]?.changeSet?.sources[0]?.title).toBe("two-houses.gml (Two houses)");
  }, 60_000);

  it("imports only the features chosen, without links to the others", async () => {
    const linked = twoHouses.replace(
      '<bldg:buildingRoom xlink:href="#h1-room"/>',
      '<generalizesTo xlink:href="#house-2"/>',
    );
    const drafted = await draft(linked, { include: ["house-1"] });
    expect(drafted.created).toEqual(["house-1"]);
    expect(drafted.findings.map((f) => f.message)).toContainEqual(
      expect.stringMatching(/^Generalizes to .* links to a feature that is not imported/),
    );
    expect((await commit(drafted)).has("house-2")).toBe(false);
  }, 60_000);

  it("lets a room its building and its storey both name be edited, then removed", async () => {
    await commit(await draft(twoHouses));
    const change = async (name: string, params: object) => {
      const opened = await editing.create(PERSON, name);
      if (!opened.ok) throw new Error(opened.error);
      const { id } = opened.value.changeSet;
      const source = await editing.createSource(PERSON, { title: "Survey", kind: "survey" });
      if (!source.ok) throw new Error(source.error);
      await editing.addSource(PERSON, id, source.value.id);
      const appended = await editing.appendAll(PERSON, id, [{ name, params }]);
      if (!appended.ok) throw new Error(`${appended.error} ${JSON.stringify(appended.details)}`);
      const validated = await editing.validate(PERSON, id);
      if (!validated.ok) throw new Error(validated.error);
      expect(validated.value.findings.filter((f) => f.severity === "error")).toEqual([]);
      const done = await editing.commit(PERSON, id);
      if (!done.ok) throw new Error(`${done.error} ${JSON.stringify(done.details)}`);
    };
    const links = async () =>
      (
        await tx.query<{ parent: string; rooms: number }>(
          `select f.objectid as parent, count(*)::int as rooms
             from citydb.property p join citydb.feature f on f.id = p.feature_id
             join citydb.feature room on room.id = p.val_feature_id
            where p.name = 'buildingRoom' and room.objectid = 'h1-room'
              and f.termination_date is null and room.termination_date is null
            group by f.objectid order by f.objectid`,
        )
      ).rows;
    const both = [
      { parent: "h1-storey", rooms: 1 },
      { parent: "house-1", rooms: 1 },
    ];
    expect(await links()).toEqual(both);
    const values = [{ type: "core:Code", value: "Kitchen" }];
    await change("set-property", { objectids: ["h1-room"], property: "core:name", values });
    expect(await links()).toEqual(both);
    const { rows: house } = await tx.query<{ id: number }>(
      "select id::int from citydb.feature where objectid = 'house-1' and termination_date is null",
    );
    await change("remove-feature", { objectid: "house-1", baseVersion: house[0]?.id });
    expect(await currentAmong(tx, ["house-1", "h1-storey", "h1-room", "house-2"])).toEqual([
      "house-2",
    ]);
  }, 60_000);

  it("refuses a feature the model already has, and leaves the model's as it is", async () => {
    await commit(await draft(twoHouses));
    const inspected = await inspect(twoHouses.replace('gml:id="house-2"', 'gml:id="house-3"'));
    expect(inspected.features.map((f) => f.problem)).toEqual([
      "The model already has a feature with this identifier.",
      undefined,
    ]);
    const inside = await inspect(twoHouses.replace('gml:id="house-1"', 'gml:id="house-4"'));
    expect(inside.features[0]?.problem).toBe(
      "The model already has h1-ground, which it contains, and 7 more.",
    );
    const refused = await send("/imports/citygml", twoHouses, {
      mapping: JSON.stringify({ include: ["house-1"] }),
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      details: ["house-1: The model already has a feature with this identifier."],
    });
    const { rows } = await tx.query(
      "select count(*)::int as versions from citydb.feature where objectid = 'house-1'",
    );
    expect(rows).toEqual([{ versions: 1 }]);
  }, 60_000);

  it("refuses a file in another CRS, and takes one that names the plan and its heights", async () => {
    const inCrs = (name: string) => twoHouses.replace("urn:ogc:def:crs:EPSG::25833", name);
    const other = inCrs("EPSG:25832");
    expect((await inspect(other)).crsMatch).toBe("other");
    // Saying that it is in the database's does not change what the file says.
    const refused = await send("/imports/citygml", other, {
      mapping: JSON.stringify({ crs: "EPSG:25833" }),
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      details: ["The file is in EPSG:25832, the database in EPSG:25833. Reproject the file first."],
    });
    const compound = "urn:ogc:def:crs,crs:EPSG::25833,crs:EPSG::5783";
    expect((await inspect(inCrs(compound))).crsMatch).toBe("same");
    expect((await inspect(inCrs("EPSG:5556"))).crsMatch).toBe("same");
  });

  it("asks a person for the CRS when the file names one EPSq does not recognize", async () => {
    const unnamed = twoHouses.replace("urn:ogc:def:crs:EPSG::25833", "urn:adv:crs:ETRS89_UTM33");
    expect((await inspect(unnamed)).crsMatch).toBe("unknown");
    const refused = await send("/imports/citygml", unnamed, { mapping: "{}" });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      details: [expect.stringMatching(/ETRS89_UTM33.*Confirm that its coordinates/)],
    });
    expect((await draft(unnamed, { crs: "EPSG:25833" })).created).toHaveLength(2);
  }, 60_000);

  it("says why a file cannot be read", async () => {
    const response = await send("/imports/citygml/inspect", "<CityModel/>");
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "This file cannot be imported.",
      details: ["It is not a CityGML file: it holds a CityModel."],
    });
  });

  it("imports through MCP for a model, as a draft a person commits", async () => {
    const response = await app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "map_import",
          arguments: {
            model: { provider: "test", id: "test-model" },
            instruction: "Import the second house of this file.",
            citygml: twoHouses,
            source: "two-houses.gml",
            include: ["house-2"],
          },
        },
      }),
    });
    const { result } = (await response.json()) as {
      result: { isError?: boolean; structuredContent: object };
    };
    expect(result.isError ?? false).toBe(false);
    expect(result.structuredContent).toMatchObject({
      created: ["house-2"],
      refused: [],
      changeSet: { status: "validated" },
    });
  }, 60_000);

  it.skipIf(!existsSync(exampleFolder)).each(examples)(
    "holds the OGC example %s as its file gives it",
    async (name) => {
      const path = new URL(name, exampleFolder);
      const read = readCityGml(readFileSync(path), registry, () => "unnamed");
      if (!read.ok) throw new Error(read.why);
      // Only the content is compared here, so the file's CRS is taken for the database's.
      const gml = readFileSync(path, "utf8").replaceAll('srsName="EPSG:3946"', "");
      const drafted = await draft(gml, { crs: "EPSG:25833" });
      // Two of them hold defects of their own (corners that coincide, folded surfaces), which the
      // review reports as errors: accepted here, as a person can.
      expect(drafted.findings.map((f) => f.ruleId.split(".")[0])).not.toContain("semantic");
      await tx.query(
        `update epsq.finding set status = 'waived', waiver_reason = 'As in the file', closed_at = now(),
              waived_by = (select id from epsq.agent where name = $2 limit 1)
        where change_set_id = $1`,
        [drafted.changeSet.id, PERSON],
      );
      const validated = await editing.validate(PERSON, drafted.changeSet.id);
      if (!validated.ok) throw new Error(validated.error);
      const rows = await commit(drafted);
      for (const feature of read.file.features) await expectAsInFile(named(feature), rows);
    },
    120_000,
  );
});

/** Features the file gives no id get another at each reading: only the named are compared. */
const named = (file: FileFeature): FileFeature => ({
  ...file,
  feature: namedTree(file.feature),
  values: file.values.filter((v) => v.objectid !== "unnamed"),
});
const namedTree = (feature: NewFeature): NewFeature => ({
  ...feature,
  children: feature.children
    .filter((c) => c.feature.objectid !== "unnamed")
    .map((c) => ({ ...c, feature: namedTree(c.feature) })),
});

/** A value as text: whole numbers read back as strings, and a date as its midnight. */
const textOf = (value: unknown) =>
  value === undefined ? "" : String(value).replace(/T00:00:00\.000Z$/, "");

/** A ring to the micrometre: the check reads the database's coordinates to nine decimals. */
const micrometres = (ring: readonly (readonly number[])[]) =>
  ring.map((point) => point.map((c) => Number(c.toFixed(6))));

/** An id of the file; the ids an import makes up all read the same. */
const idOf = (objectid: string) => (objectid.startsWith("epsq-gml-test-") ? "unnamed" : objectid);

/** Each feature's geometries as text: their kind and every polygon with its id and rings. */
function shapesOf(tree: GeometryTree): Map<string, string[]> {
  const shapes = new Map<string, string[]>();
  const visit = (node: GeometryTree) => {
    shapes.set(
      node.objectid,
      node.geometries
        .map(({ geometry }) =>
          JSON.stringify([
            geometry.type,
            geometry.polygons.map((p) => [
              idOf(p.objectid),
              micrometres(p.exterior),
              (p.interiors ?? []).map(micrometres),
            ]),
          ]),
        )
        .toSorted(),
    );
    for (const c of node.children) visit(c.feature);
  };
  visit(tree);
  return shapes;
}
