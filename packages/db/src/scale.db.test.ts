/**
 * The editor's reads at scale (roadmap R1.5), opt-in: `SCALE_N=1000000 pnpm test:db scale`.
 * Adds SCALE_N synthetic buildings with a function, a roof type on half and a name on a tenth,
 * spread over 50 km around the Berlin tile of the dev data, inside a rolled-back transaction;
 * then runs each read under EXPLAIN ANALYZE and checks its time. SCALE_OUT names a file for
 * the plans.
 */
import { writeFileSync } from "node:fs";
import pg from "pg";
import { expect, it } from "vitest";
import { attributesOf, countMissing, findFeatures, listFeatures, loadRegistry } from "./index.ts";
import type { Queryable } from "./queryable.ts";

const N = Number(process.env.SCALE_N ?? 0);
/** Per query, with EXPLAIN ANALYZE's own overhead; generous, since machines differ. */
const BUDGET_MS = 1000;
const BLOCK = [392500, 5819000, 393300, 5819800] as const;

it.skipIf(N === 0 || process.env.PGHOST === undefined)(
  "answers find, attributes and selection completeness within budget",
  async () => {
    const pool = new pg.Pool();
    const tx = await pool.connect();
    try {
      await tx.query("begin");
      await tx.query(
        `insert into citydb.feature (objectclass_id, objectid, envelope, creation_date)
         select (select o.id from citydb.objectclass o join citydb.namespace n on n.id = o.namespace_id
                  where n.alias = 'bldg' and o.classname = 'Building'),
                'SYN' || lpad(g::text, 8, '0'),
                st_force3d(st_makeenvelope(x, y, x + 20, y + 20,
                  (select srid from citydb.database_srs))), now()
           from (select g, 392000 + random() * 50000 as x, 5800000 + random() * 50000 as y
                   from generate_series(1, $1) g) s`,
        [N],
      );
      await tx.query(
        `with ns as (select id, alias from citydb.namespace),
              code as (select id from citydb.datatype where typename = 'Code'),
              syn as (select id from citydb.feature where objectid like 'SYN%')
         insert into citydb.property (feature_id, datatype_id, namespace_id, name, val_string)
         select id, (table code), (select id from ns where alias = 'bldg'), 'function',
                '31001_' || (1000 + (id % 40)) from syn
         union all
         select id, (table code), (select id from ns where alias = 'bldg'), 'roofType',
                (1000 + (id % 9) * 100)::text from syn where id % 2 = 0
         union all
         select id, (table code), (select id from ns where alias = 'core'), 'name',
                'Synthetic building ' || id from syn where id % 10 = 0`,
      );
      await tx.query("analyze citydb.feature");
      await tx.query("analyze citydb.property");

      const registry = await loadRegistry(tx);
      const times: { label: string; ms: number }[] = [];
      const plans: string[] = [];
      const explaining = (label: string): Queryable => ({
        async query<Row>(text: string, params?: readonly unknown[]) {
          const { rows } = await tx.query<{ "QUERY PLAN": string }>(
            `explain (analyze, buffers) ${text}`,
            params as unknown[],
          );
          const plan = rows.map((r) => r["QUERY PLAN"]).join("\n");
          times.push({ label, ms: Number(/Execution Time: ([\d.]+)/.exec(plan)?.[1]) });
          plans.push(`--- ${label}\n${plan}`);
          return tx.query(text, params as unknown[]) as unknown as Promise<{ rows: Row[] }>;
        },
      });
      const page = { limit: 50, offset: 0 };
      const className = "bldg:Building";
      const find = (label: string, query: Parameters<typeof findFeatures>[2]) =>
        findFeatures(explaining(label), registry, query, page);
      await find("text: an objectid", { text: "DEBE01YYK000019h" });
      await find("text: part of a name", { text: "Landgericht" });
      await find("class", { className });
      await find("class, function =", {
        className,
        where: [{ property: "bldg:function", op: "=", value: "31001_3015" }],
      });
      await find("class, roof type missing", {
        className,
        where: [{ property: "bldg:roofType", op: "missing" }],
      });
      await find("class, box, function =", {
        className,
        area: { bbox: BLOCK },
        where: [{ property: "bldg:function", op: "=", value: "31001_1010" }],
      });
      await attributesOf(explaining("attributes of a class"), registry, className);
      await listFeatures(explaining("list a class"), { className, limit: 100, offset: 0 });
      await listFeatures(explaining("list, search"), { search: "Landgericht", ...page });
      await countMissing(
        explaining("completeness of a selection"),
        registry,
        [{ class: "bldg:AbstractBuilding", properties: ["bldg:function", "bldg:roofType"] }],
        ["DEBE01YYK000019h", "DEBE01YYK000017e", "SYN00000001"],
      );
      if (process.env.SCALE_OUT !== undefined) {
        const summary = times.map((t) => `${t.label}: ${t.ms} ms`).join("\n");
        writeFileSync(process.env.SCALE_OUT, `${summary}\n\n${plans.join("\n\n")}\n`);
      }
      expect(times.filter((t) => t.ms > BUDGET_MS)).toEqual([]);
    } finally {
      await tx.query("rollback");
      tx.release();
      await pool.end();
    }
  },
  600_000,
);
