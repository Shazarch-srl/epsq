/**
 * Roadmap M1 exit check against the buildings in the dev 3DCityDB: a person updates an
 * attribute on 500 buildings in one change set, commits it, and every new value can be traced
 * to who, why and which source. Rolled back afterwards. Run with `pnpm test:db`.
 */

import { type FeatureVersionRecord, MAX_OBJECTIDS } from "@epsq/core";
import { getFeature, loadRegistry, selectFeatures } from "@epsq/db";
import type { Registry } from "@epsq/schema";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { createEditing } from "./editing.ts";
import { savepointTransact } from "./transaction.ts";

const COUNT = 500;
const FUNCTION_LIST =
  "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_function.xml";
const configured = process.env.PGHOST !== undefined;

/** The parts of API answers this test reads. */
interface Reply {
  readonly id: string;
  readonly changeSet: { readonly id: string; readonly status: string };
  readonly findings: unknown[];
  /** One per copied feature: the buildings and every feature they contain. */
  readonly versions: { readonly objectid: string }[];
}

describe.skipIf(!configured)("M1 exit: 500 buildings in one change set", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  let registry: Registry;
  let objectids: string[];

  beforeAll(async () => {
    pool = new pg.Pool();
    tx = await pool.connect();
    await tx.query("begin");
    registry = await loadRegistry(tx);
    const selected = await selectFeatures(tx, registry, {
      className: "bldg:Building",
      limit: MAX_OBJECTIDS,
    });
    objectids = selected.objectids.slice(0, COUNT);
  });
  afterAll(async () => {
    await tx?.query("rollback");
    tx?.release();
    await pool?.end();
  });

  it("commits the edit and traces every new value to who, why and which source", async (context) => {
    if (objectids.length < COUNT) context.skip(); // the dev database holds too few buildings

    // Its own person: the other database tests run in parallel, and creating the same person
    // in two open transactions makes one wait for the other (unique name).
    let ids = 0;
    const app = createApp({
      version: "test",
      editing: createEditing({
        registry,
        profile: NO_PROFILE,
        transact: savepointTransact(tx),
        newId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`,
        // Later than any commit in the dev database, so no building changed since it opened.
        now: () => new Date(Date.UTC(2100, 0, 1, 12, ids)),
      }),
      person: "Max Mapper",
    });
    const post = async (path: string, body: unknown = {}) => {
      const response = await app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(response.status, path).toBe(200);
      return (await response.json()) as Reply;
    };

    const intent = "Set building functions from the 2026 land-use survey";
    const id: string = (await post("/change-sets", { intent })).changeSet.id;
    const source = await post("/sources", { kind: "survey", title: "Land-use survey 2026" });
    await post(`/change-sets/${id}/sources`, { sourceId: source.id });
    await post(`/change-sets/${id}/operations`, {
      name: "set-property",
      params: {
        objectids,
        property: "bldg:function",
        values: [{ type: "core:Code", value: "1000", qualifiers: { codeSpace: FUNCTION_LIST } }],
      },
    });
    const validated = await post(`/change-sets/${id}/validate`);
    expect(validated.findings).toEqual([]);
    expect(validated.changeSet.status).toBe("validated");

    const started = performance.now();
    const committed = await post(`/change-sets/${id}/commit`);
    const seconds = (performance.now() - started) / 1000;
    const copied = new Set(committed.versions.map((v) => v.objectid));
    expect(objectids.every((o) => copied.has(o))).toBe(true);
    console.info(
      `Committed ${COUNT} buildings (${committed.versions.length} features) in ${seconds.toFixed(1)} s`,
    );

    const current = await tx.query<{ objectid: string; id: string }>(
      "select objectid, id from citydb.feature where objectid = any($1) and termination_date is null",
      [objectids],
    );
    expect(current.rows).toHaveLength(COUNT);
    for (const objectid of [objectids[0], objectids[COUNT / 2], objectids[COUNT - 1]]) {
      const response = await app.request(`/history?objectid=${objectid}`);
      const [latest, previous] = (await response.json()) as FeatureVersionRecord[];
      expect(latest).toMatchObject({
        reasonForUpdate: intent,
        updatingPerson: "Max Mapper",
        changeSet: {
          id,
          committedBy: "Max Mapper",
          sources: [{ title: "Land-use survey 2026" }],
        },
      });
      expect(latest?.terminationDate).toBeUndefined();
      expect(previous?.terminationDate).toBeDefined();

      const feature = await getFeature(tx, registry, Number(latest?.id));
      const functions = feature?.properties.filter((p) => p.name === "bldg:function");
      expect(functions).toMatchObject([{ value: "1000", definition: "residential building" }]);
    }
  }, 300_000);
});
