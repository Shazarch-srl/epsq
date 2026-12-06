/**
 * The Berlin Mitte case (cases/berlin-mitte, docs/tutorial/berlin-mitte.md) done through the API
 * against the dev 3DCityDB, as a trainee does it in the editor; the case's own check says every
 * step is done. Keeps the case working as EPSq changes. Rolled back afterwards. Needs the Berlin
 * tile in the dev database; skipped without it. Run with `pnpm test:db`.
 */

import { readFile } from "node:fs/promises";
import { findFeatures, groundIn, loadRegistry, reprojectPlan } from "@epsq/db";
import { type Profile, parseProfile } from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, type ReadStore } from "./app.ts";
import { createEditing } from "./editing.ts";
import { savepointTransact } from "./transaction.ts";

const configured = process.env.PGHOST !== undefined;
const CASE = new URL("../../../cases/berlin-mitte/", import.meta.url);
const PART = "DEBE3DHRvSUoxIfN";
const COURT = "DEBE01YYK000019h";

interface Reply {
  readonly id: string;
  readonly changeSet: { readonly id: string; readonly status: string };
  readonly findings: readonly unknown[];
  readonly features: readonly { readonly objectid: string; readonly name?: string }[];
  readonly created: readonly string[];
}

describe.skipIf(!configured)("the Berlin Mitte case", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  let profile: Profile;
  let check: string;

  /** The case's check (check.sql): each step's status, in order. */
  const steps = async () =>
    (await tx.query<{ Status: string }>(check)).rows.map((r) => r.Status).join(" ");

  beforeAll(async () => {
    pool = new pg.Pool();
    tx = await pool.connect();
    await tx.query("begin");
    const registry = await loadRegistry(tx);
    const file = new URL("../../../profiles/example-lod2.json", import.meta.url);
    const parsed = parseProfile(JSON.parse(await readFile(file, "utf8")), registry);
    if (!parsed.ok) throw new Error(parsed.error.join(" "));
    profile = parsed.value;
    check = await readFile(new URL("check.sql", CASE), "utf8");
  });
  afterAll(async () => {
    await tx?.query("rollback");
    tx?.release();
    await pool?.end();
  });

  it("finds, corrects from the survey, adds the annex, and the check says done", async (ctx) => {
    const loaded = await tx.query("select 1 from citydb.feature where objectid = $1", [PART]);
    if (loaded.rowCount === 0) ctx.skip();
    expect(await steps()).toBe("done to do to do to do to do to do");

    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile,
      transact: savepointTransact(tx),
      // Own prefix and person: database tests run in parallel transactions (see m2-exit).
      newId: () => `00000000-0000-4000-8009-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 6, 10, ids)),
    });
    const store = {
      registry,
      srid: 25833,
      profile,
      reproject: (points, srid) => reprojectPlan(tx, points, srid),
      groundIn: (box) => groundIn(tx, box),
      findFeatures: (query, page) => findFeatures(tx, registry, query, page),
    } as Partial<ReadStore> as ReadStore;
    const app = createApp({
      version: "test",
      store,
      editing,
      identify: () => "Tina Trainee",
      newId: () => "case-annex",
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

    // Find the court by part of its name, then by its function.
    const named = await post("/features/find", { text: "Landgericht" });
    expect(named.features.map((f) => f.objectid)).toContain(COURT);
    const byFunction = await post("/features/find", {
      className: "bldg:Building",
      where: [{ property: "bldg:function", op: "=", value: "31001_3015" }],
    });
    expect(byFunction.features.map((f) => f.objectid)).toContain(COURT);

    // Corrections from the survey, in one change set sourced from it.
    const survey = await post("/sources", {
      kind: "survey",
      title: "Survey of the Littenstraße court, 2026",
      capturedAt: "2026-11-20",
      crs: "EPSG:4326",
      accuracyMeters: 0.05,
    });
    const corrections = (
      await post("/change-sets", { intent: "Court corrections from the 2026 survey" })
    ).changeSet.id;
    await post(`/change-sets/${corrections}/sources`, { sourceId: survey.id });
    await post(`/change-sets/${corrections}/operations`, {
      name: "set-property",
      params: {
        objectids: [PART],
        property: "bldg:roofType",
        values: [{ type: "core:Code", value: "3100" }],
      },
    });
    await post(`/change-sets/${corrections}/operations`, {
      name: "set-property",
      params: {
        objectids: [COURT],
        property: "bldg:storeysAboveGround",
        values: [{ type: "core:Integer", value: 5 }],
      },
    });
    // The court's roof types are on its parts, as in all of Berlin's data, but the example
    // profile asks every building for one: the trainee reads the finding and waives it.
    const validated = await post(`/change-sets/${corrections}/validate`);
    expect(validated.findings).toEqual([
      expect.objectContaining({
        objectid: COURT,
        ruleId: "completeness.required-property",
        details: expect.objectContaining({ property: "bldg:roofType" }),
        blocking: false,
      }),
    ]);
    const [finding] = validated.findings as { id: string }[];
    await post(`/findings/${finding?.id}/waive`, {
      reason: "The court's roof types are recorded on its building parts.",
    });
    expect((await post(`/change-sets/${corrections}/commit`)).changeSet.status).toBe("committed");
    // The new version keeps the old one's row order: the inspector reads a height's parts in it.
    const heights = await tx.query<{ current: boolean; parts: string }>(
      `select f.termination_date is null as current, string_agg(c.name, ' ' order by c.id) as parts
         from citydb.feature f
         join citydb.property h on h.feature_id = f.id and h.name = 'height'
         join citydb.property c on c.parent_id = h.id
        where f.objectid = $1 group by f.id order by f.id`,
      [PART],
    );
    expect(heights.rows).toEqual([
      { current: false, parts: "value status lowReference highReference" },
      { current: true, parts: "value status lowReference highReference" },
    ]);

    // The annex from the survey's outline: its own draft, sourced from the file.
    const outline = await readFile(new URL("survey-2026/annex.geojson", CASE));
    const form = (fields: Record<string, string>) => {
      const body = new FormData();
      body.set("file", new File([outline], "annex.geojson"));
      for (const [k, v] of Object.entries(fields)) body.set(k, v);
      return { method: "POST", body };
    };
    const inspected = (await (
      await app.request("/imports/footprints/inspect", form({}))
    ).json()) as { crs: string; ground?: number; footprints: { label: string; area: number }[] };
    expect(inspected.crs).toBe("EPSG:4326");
    expect(inspected.footprints.map((f) => f.label)).toEqual(["Court annex (archive)"]);
    expect(inspected.footprints[0]?.area).toBeCloseTo(72.1, 0);
    expect(inspected.ground).toBeDefined();
    const imported = await app.request(
      "/imports/footprints",
      form({
        mapping: JSON.stringify({
          include: [0],
          height: { property: "height" },
          ground: inspected.ground,
        }),
        intent: "Court annex from the 2026 survey",
      }),
    );
    expect(imported.status).toBe(200);
    const annex = (await imported.json()) as Reply;
    const [objectid] = annex.created;
    const draft = annex.changeSet.id;
    await post(`/change-sets/${draft}/sources`, { sourceId: survey.id });
    // The import does not take the file's name: the trainee gives it with the codes.
    for (const [property, value] of [
      ["core:name", "Court annex (archive)"],
      ["bldg:function", "31001_3015"],
      ["bldg:roofType", "1000"],
    ]) {
      await post(`/change-sets/${draft}/operations`, {
        name: "set-property",
        params: { objectids: [objectid], property, values: [{ type: "core:Code", value }] },
      });
    }
    expect((await post(`/change-sets/${draft}/validate`)).findings).toEqual([]);
    expect((await post(`/change-sets/${draft}/commit`)).changeSet.status).toBe("committed");

    expect(await steps()).toBe("done done done done done done");
  }, 120_000);
});
