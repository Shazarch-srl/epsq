/**
 * Roadmap M2 exit check against the dev 3DCityDB: a person models a block of 20 LoD 2
 * buildings from footprints with the building tool, gives each a function and a roof type,
 * and commits them with zero open findings under the example profile. Rolled back afterwards.
 * Run with `pnpm test:db`.
 */

import { readFile } from "node:fs/promises";
import { getFeature, loadRegistry } from "@gromatica/db";
import {
  buildBuilding,
  type NewFeature,
  type Roof,
  toFootprint,
  type Vec2,
} from "@gromatica/geometry";
import type { Registry } from "@gromatica/schema";
import { type Profile, parseProfile } from "@gromatica/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { createEditing } from "./editing.ts";
import { savepointTransact } from "./transaction.ts";

const configured = process.env.PGHOST !== undefined;
const FUNCTION_LIST =
  "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_function.xml";
/** AdV roof type codes, as the dev data carries them (without a code space). */
const ROOF_CODE: Readonly<Record<Roof["type"], string>> = {
  flat: "1000",
  shed: "2100",
  gable: "3100",
  hip: "3200",
};
/** An empty lot east of the test buildings in the dev data (EPSG:25833), ground at 36 m. */
const ORIGIN: Vec2 = [393020, 5819700];
const GROUND = 36;

interface Plot {
  readonly objectid: string;
  readonly points: Vec2[];
  readonly roof: Roof["type"];
  readonly eaves: number;
}

/**
 * Two terraces of ten houses facing each other across a 16 m street, party walls shared,
 * hipped at the ends; the last house is L-shaped with a flat roof.
 */
function block(): Plot[] {
  const rows = [
    { y: 0, widths: [10, 8, 8, 9, 8, 8, 9, 8, 8, 10] },
    { y: 28, widths: [12, 8, 9, 8, 8, 9, 8, 8, 8, 8] },
  ];
  const roofs: Roof["type"][] = [
    "gable",
    "gable",
    "shed",
    "gable",
    "flat",
    "gable",
    "gable",
    "shed",
  ];
  const plots: Plot[] = [];
  for (const [r, row] of rows.entries()) {
    let x = ORIGIN[0];
    for (const [i, width] of row.widths.entries()) {
      const y = ORIGIN[1] + row.y;
      const last = r === 1 && i === row.widths.length - 1;
      const points: Vec2[] = last
        ? [
            [x, y],
            [x + width, y],
            [x + width, y + 20],
            [x + 4, y + 20],
            [x + 4, y + 12],
            [x, y + 12],
          ]
        : [
            [x, y],
            [x + width, y],
            [x + width, y + 12],
            [x, y + 12],
          ];
      const end = i === 0 || i === row.widths.length - 1;
      plots.push({
        objectid: `groma-m2-exit-${String(plots.length + 1).padStart(2, "0")}`,
        points,
        roof: last ? "flat" : end ? "hip" : (roofs[(i + r) % roofs.length] ?? "gable"),
        eaves: 6 + ((i * 7 + r * 3) % 4),
      });
      x += width;
    }
  }
  return plots;
}

/** The building tool's tree for a plot, as the editor makes it. */
function building(plot: Plot): NewFeature {
  const footprint = toFootprint(plot.points);
  if (!footprint.ok) throw new Error(`${plot.objectid}: ${JSON.stringify(footprint.problems)}`);
  const roof: Roof =
    plot.roof === "flat" ? { type: "flat" } : { type: plot.roof, ridgeHeight: plot.eaves + 3.5 };
  const built = buildBuilding({
    objectid: plot.objectid,
    footprint: footprint.footprint,
    baseHeight: GROUND,
    eavesHeight: plot.eaves,
    lod: 2,
    roof,
  });
  if (!built.ok) throw new Error(`${plot.objectid}: ${JSON.stringify(built.problems)}`);
  return built.feature;
}

/** The parts of API answers this test reads. */
interface Reply {
  readonly id: string;
  readonly changeSet: { readonly id: string; readonly status: string };
  readonly findings: unknown[];
  /** Every feature the commit created: the buildings and their boundary surfaces. */
  readonly created: { readonly objectid: string }[];
}

describe.skipIf(!configured)("M2 exit: a block of 20 LoD 2 buildings from footprints", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  let registry: Registry;
  let profile: Profile;

  beforeAll(async () => {
    pool = new pg.Pool();
    tx = await pool.connect();
    await tx.query("begin");
    registry = await loadRegistry(tx);
    const file = new URL("../../../profiles/example-lod2.json", import.meta.url);
    const parsed = parseProfile(JSON.parse(await readFile(file, "utf8")), registry);
    if (!parsed.ok) throw new Error(parsed.error.join(" "));
    profile = parsed.value;
  });
  afterAll(async () => {
    await tx?.query("rollback");
    tx?.release();
    await pool?.end();
  });

  it("commits the block with zero findings under the example profile", async () => {
    // Ids and person differ from the other database tests: they run in parallel, and
    // inserting the same keys in two open transactions makes one wait for the other.
    let ids = 0;
    const app = createApp({
      version: "test",
      editing: createEditing({
        registry,
        profile,
        transact: savepointTransact(tx),
        newId: () => `00000000-0000-4000-8002-${String(++ids).padStart(12, "0")}`,
        now: () => new Date(Date.UTC(2026, 11, 4, 12, ids)),
      }),
      identify: () => "Bea Modeller",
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

    const plots = block();
    expect(plots).toHaveLength(20);
    const id = (await post("/change-sets", { intent: "Model the terrace block on the empty lot" }))
      .changeSet.id;
    const source = await post("/sources", { kind: "survey", title: "Footprint survey 2026" });
    await post(`/change-sets/${id}/sources`, { sourceId: source.id });
    for (const plot of plots) {
      await post(`/change-sets/${id}/operations`, {
        name: "create-feature",
        params: {
          feature: building(plot),
          generator: { tool: "m2-exit test", version: "1", inputs: { footprint: plot.points } },
        },
      });
    }
    await post(`/change-sets/${id}/operations`, {
      name: "set-property",
      params: {
        objectids: plots.map((p) => p.objectid),
        property: "bldg:function",
        values: [{ type: "core:Code", value: "1000", qualifiers: { codeSpace: FUNCTION_LIST } }],
      },
    });
    for (const [type, code] of Object.entries(ROOF_CODE)) {
      const objectids = plots.filter((p) => p.roof === type).map((p) => p.objectid);
      if (objectids.length === 0) continue;
      await post(`/change-sets/${id}/operations`, {
        name: "set-property",
        params: {
          objectids,
          property: "bldg:roofType",
          values: [{ type: "core:Code", value: code }],
        },
      });
    }

    const validated = await post(`/change-sets/${id}/validate`);
    expect(validated.findings).toEqual([]);
    expect(validated.changeSet.status).toBe("validated");
    const committed = await post(`/change-sets/${id}/commit`);
    expect(committed.changeSet.status).toBe("committed");
    const created = new Set(committed.created.map((c) => c.objectid));
    expect(plots.every((p) => created.has(p.objectid))).toBe(true);

    const solids = await tx.query<{ objectid: string }>(
      `select f.objectid from citydb.feature f
       join citydb.property p on p.feature_id = f.id and p.name = 'lod2Solid'
       where f.objectid = any($1) and f.termination_date is null`,
      [plots.map((p) => p.objectid)],
    );
    expect(solids.rows).toHaveLength(20);

    const [first] = plots;
    const row = await tx.query<{ id: string }>(
      "select id from citydb.feature where objectid = $1 and termination_date is null",
      [first?.objectid],
    );
    const feature = await getFeature(tx, registry, Number(row.rows[0]?.id));
    expect(feature?.properties).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "bldg:function", definition: "residential building" }),
        expect.objectContaining({ name: "bldg:roofType", value: ROOF_CODE.hip }),
      ]),
    );
  }, 300_000);
});
