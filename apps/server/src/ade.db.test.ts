/**
 * An ADE registered in the database is edited like CityGML's own classes (ADR-0002, roadmap R5
 * step 6). The ADE is made up for this test: a namespace, a feature type and a data type
 * registered in 3DCityDB v5's metadata tables as its documentation describes
 * (https://docs.3dcitydb.org/1.3/3dcitydb/metadata-module/), in a transaction rolled back
 * afterwards. Not covered: properties an ADE adds to an existing class through an `ADEOf…`
 * hook (OGC 20-010 §9.3), as v5's documentation does not say how they are stored.
 * Needs the dev database: run with `pnpm test:db`.
 */
import { countByClass, findFeatures, getFeature, loadRegistry } from "@epsq/db";
import { buildObject } from "@epsq/geometry";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { createEditing } from "./editing.ts";
import type { ReadStore } from "./reads.ts";
import { savepointTransact } from "./transaction.ts";

const configured = process.env.PGHOST !== undefined;

/** What the routes this test posts to answer, as far as it reads them. */
interface Reply {
  readonly id: string;
  readonly changeSet: { readonly id: string; readonly status: string };
  readonly findings: readonly unknown[];
  readonly features: readonly { readonly id: number; readonly objectid: string }[];
}
const URI = "https://epsq.example/ade/test/1.0";

/** Registers the test ADE: `tade:Kiosk`, a construction, and `tade:OpeningHours`. */
async function registerTestAde(db: pg.PoolClient) {
  const next = async (table: string) =>
    Number((await db.query(`select coalesce(max(id), 0) + 1 as n from citydb.${table}`)).rows[0].n);
  const { rows } = await db.query<{ id: number }>(
    `insert into citydb.ade (name, description, version)
     values ('EPSq Test ADE', 'Made up to test that EPSq follows the metadata.', '1.0')
     returning id`,
  );
  const ade = rows[0]?.id;
  const namespace = await next("namespace");
  await db.query(
    "insert into citydb.namespace (id, alias, namespace, ade_id) values ($1, 'tade', $2, $3)",
    [namespace, URI, ade],
  );
  const text = (name: string, description: string) => ({
    name,
    namespace: URI,
    type: "core:String",
    description,
    join: { table: "property", fromColumn: "id", toColumn: "parent_id" },
  });
  await db.query(
    `insert into citydb.datatype (id, supertype_id, typename, is_abstract, ade_id, namespace_id, schema)
     values ($1, null, 'OpeningHours', 0, $2, $3, $4)`,
    [
      await next("datatype"),
      ade,
      namespace,
      {
        table: "property",
        identifier: "tade:OpeningHours",
        description: "When the kiosk is open.",
        properties: [text("opens", "Opening time."), text("closes", "Closing time.")],
      },
    ],
  );
  await db.query(
    `insert into citydb.objectclass
       (id, superclass_id, classname, is_abstract, is_toplevel, ade_id, namespace_id, schema)
     select $1, o.id, 'Kiosk', 0, 1, $2, $3, $4
       from citydb.objectclass o join citydb.namespace n on n.id = o.namespace_id
      where n.alias = 'con' and o.classname = 'AbstractConstruction'`,
    [
      await next("objectclass"),
      ade,
      namespace,
      {
        table: "feature",
        identifier: "tade:Kiosk",
        description: "A small shop on the street.",
        properties: [
          { name: "operator", namespace: URI, type: "core:String", description: "Who runs it." },
          { name: "kind", namespace: URI, type: "core:Code", description: "What it sells." },
          {
            name: "openingHours",
            namespace: URI,
            type: "tade:OpeningHours",
            description: "When it is open.",
          },
        ],
      },
    ],
  );
}

describe.skipIf(!configured)("an ADE registered in the database", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;

  beforeAll(async () => {
    pool = new pg.Pool();
    tx = await pool.connect();
    await tx.query("begin");
  });
  afterAll(async () => {
    await tx?.query("rollback");
    tx?.release();
    await pool?.end();
  });

  it("is offered, written, read back and found like CityGML's own classes", async () => {
    await registerTestAde(tx);
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      // Own prefix: database tests run in parallel transactions (see m2-exit).
      newId: () => `00000000-0000-4000-800a-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 7, 10, ids)),
    });
    const store = {
      registry,
      srid: 25833,
      profile: NO_PROFILE,
      countByClass: () => countByClass(tx),
      getFeature: (id) => getFeature(tx, registry, id),
      findFeatures: (query, page) => findFeatures(tx, registry, query, page),
    } as Partial<ReadStore> as ReadStore;
    const app = createApp({ version: "test", store, editing, identify: () => "Ada Tester" });
    const get = async <T = unknown>(path: string): Promise<T> => {
      const response = await app.request(path);
      expect(response.status, path).toBe(200);
      return (await response.json()) as T;
    };
    const post = async (path: string, body: unknown = {}) => {
      const response = await app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(response.status, path).toBe(200);
      return (await response.json()) as Reply;
    };

    // The class, its properties and its data type, as the editor's forms read them.
    expect(await get("/registry/classes")).toContainEqual(
      expect.objectContaining({
        name: "tade:Kiosk",
        superclass: "con:AbstractConstruction",
        isTopLevel: true,
        ade: "EPSq Test ADE",
      }),
    );
    const properties = await get<{ name: string; type?: string }[]>(
      "/registry/classes/tade:Kiosk/properties",
    );
    expect(properties).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "tade:operator", type: "core:String" }),
        expect.objectContaining({ name: "tade:kind", type: "core:Code" }),
        expect.objectContaining({ name: "tade:openingHours", type: "tade:OpeningHours" }),
        // Inherited from CityGML's construction module.
        expect.objectContaining({ name: "con:height", type: "con:Height" }),
      ]),
    );
    expect(await get("/registry/types")).toContainEqual(
      expect.objectContaining({ name: "tade:OpeningHours" }),
    );

    // A kiosk made with a box, its ADE properties set, committed with a source.
    const box = buildObject({
      objectid: "epsq-test-kiosk",
      className: "frn:CityFurniture",
      at: [392500, 5819500, 35],
      shape: { kind: "box", width: 3, depth: 2, height: 2.6, rotation: 0 },
    });
    if (!box.ok) throw new Error(box.problems.join(" "));
    const source = await post("/sources", { kind: "survey", title: "Kiosk survey (test)" });
    const draft = (await post("/change-sets", { intent: "A kiosk of the test ADE" })).changeSet.id;
    await post(`/change-sets/${draft}/sources`, { sourceId: source.id });
    await post(`/change-sets/${draft}/operations`, {
      name: "create-feature",
      params: { feature: { ...box.feature, className: "tade:Kiosk" } },
    });
    const set = (property: string, values: unknown[]) =>
      post(`/change-sets/${draft}/operations`, {
        name: "set-property",
        params: { objectids: ["epsq-test-kiosk"], property, values },
      });
    await set("tade:operator", [{ type: "core:String", value: "Kiosk am Spittelmarkt" }]);
    await set("tade:kind", [{ type: "core:Code", value: "newspapers" }]);
    await set("tade:openingHours", [
      {
        type: "tade:OpeningHours",
        children: [
          { name: "tade:opens", type: "core:String", value: "06:00" },
          { name: "tade:closes", type: "core:String", value: "20:00" },
        ],
      },
    ]);
    expect((await post(`/change-sets/${draft}/validate`)).findings).toEqual([]);
    expect((await post(`/change-sets/${draft}/commit`)).changeSet.status).toBe("committed");

    // Read back, listed as a layer and found by class and by an ADE property.
    expect(await get("/features/counts")).toContainEqual(
      expect.objectContaining({ className: "tade:Kiosk", count: 1, ade: "EPSq Test ADE" }),
    );
    const found = await post("/features/find", {
      className: "tade:Kiosk",
      where: [{ property: "tade:operator", op: "contains", value: "Spittelmarkt" }],
    });
    expect(found.features.map((f) => f.objectid)).toEqual(["epsq-test-kiosk"]);
    const kiosk = await get<{ className: string; properties: unknown }>(
      `/features/${found.features[0]?.id}`,
    );
    expect(kiosk).toMatchObject({ className: "tade:Kiosk" });
    expect(JSON.stringify(kiosk.properties)).toContain("06:00");
  }, 60_000);
});
