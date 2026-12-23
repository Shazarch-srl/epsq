/**
 * R10 exit check (docs/product/roadmap.md) through MCP against the dev 3DCityDB: the buildings a
 * model finds without a function are those a reference query finds; its proposal gives a function
 * only where the register states one; the review shows each value with its evidence and source,
 * and so does the history once the person commits. Rolled back afterwards; skipped when the
 * database holds too few buildings with a function. Run with `pnpm test:db`.
 */
import type { FeatureVersionRecord } from "@epsq/core";
import { findFeatures, loadRegistry } from "@epsq/db";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createEditing } from "../editing.ts";
import type { ReadStore } from "../reads.ts";
import { savepointTransact } from "../transaction.ts";

const configured = process.env.PGHOST !== undefined;
const FUNCTION = "bldg:function";
/** Buildings the case leaves without a function, and how many of them the register lists. */
const BLANK = 12;
const LISTED = 9;

/** The current buildings and their function, read from 3DCityDB's tables alone. */
const REFERENCE = `
  select f.objectid, p.val_string as code
    from citydb.feature f
    join citydb.objectclass o on o.id = f.objectclass_id and o.classname = 'Building'
    left join (citydb.property p join citydb.namespace n on n.id = p.namespace_id
                                                        and n.alias = 'bldg')
      on p.feature_id = f.id and p.name = 'function'
   where f.termination_date is null
   order by f.objectid collate "C"`;

describe.skipIf(!configured)("R10: verifiable proposals from a model", () => {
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

  const functions = async () => {
    const { rows } = await tx.query<{ objectid: string; code: string | null }>(REFERENCE);
    return new Map(rows.map((r) => [r.objectid, r.code]));
  };
  const without = async () =>
    [...(await functions())].flatMap(([objectid, code]) => (code === null ? [objectid] : []));

  it("finds the buildings without a function and proposes only what the register states", async (context) => {
    const original = [...(await functions())].flatMap(([objectid, code]) =>
      code === null ? [] : [{ objectid, code }],
    );
    const blank = original.slice(0, BLANK);
    if (blank.length < BLANK) context.skip();

    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      // Own prefix: database tests run in parallel transactions (see m2-exit).
      newId: () => `00000000-0000-4000-8010-${String(++ids).padStart(12, "0")}`,
      // Later than any commit in the dev database.
      now: () => new Date(Date.UTC(2100, 0, 1, 10, ids)),
    });
    const app = createApp({
      version: "test",
      store: {
        registry,
        profile: NO_PROFILE,
        findFeatures: (query, page) => findFeatures(tx, registry, query, page),
      } as Partial<ReadStore> as ReadStore,
      editing,
      person: "Rita Reviewer",
    });
    const request = async (path: string, body?: object) => {
      const response = await app.request(path, {
        ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
        headers: { "content-type": "application/json" },
      });
      expect(response.status, path).toBe(200);
      return response.json();
    };
    const call = async (name: string, args: object) => {
      const { result } = (await request("/mcp", {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      })) as {
        result: { isError?: boolean; content: { text: string }[]; structuredContent: unknown };
      };
      if (result.isError) throw new Error(result.content[0]?.text);
      return result.structuredContent;
    };

    // The case: a person's commit takes the function away from twelve buildings.
    const cleared = (await request("/change-sets", { intent: "Functions to look up again" })) as {
      changeSet: { id: string };
    };
    const visit = (await request("/sources", { kind: "survey", title: "Site visit" })) as {
      id: string;
    };
    const setup = `/change-sets/${cleared.changeSet.id}`;
    await request(`${setup}/sources`, { sourceId: visit.id });
    await request(`${setup}/operations`, {
      name: "set-property",
      params: { objectids: blank.map((b) => b.objectid), property: FUNCTION, values: [] },
    });
    await request(`${setup}/validate`, {});
    await request(`${setup}/commit`, {});

    // What the model finds, page by page, is what the reference query finds.
    const found: string[] = [];
    let total = 1;
    while (found.length < total) {
      const page = (await call("find", {
        class: "Building",
        where: [{ property: FUNCTION, op: "missing" }],
        limit: 5,
        offset: found.length,
      })) as { total: number; features: { objectid: string }[] };
      if (page.features.length === 0) break;
      total = page.total;
      found.push(...page.features.map((f) => f.objectid));
    }
    const missing = await without();
    expect(missing).toEqual(expect.arrayContaining(blank.map((b) => b.objectid)));
    expect([...found].sort()).toEqual([...missing].sort());

    // The register states the function of nine of them; the model proposes those alone.
    const register = blank.slice(0, LISTED).map((b, i) => ({ ...b, entry: `Entry ${i + 1}` }));
    const evidenceOf = (r: (typeof register)[number]) => `${r.entry}: function ${r.code}`;
    const proposal = {
      model: { provider: "test", id: "test-model-1" },
      instruction: "Give the buildings without a function the one the register states.",
      intent: "Functions from the register",
      source: { kind: "dataset", title: "Building register 2026" },
      operations: register.map((r) => ({
        name: "set-property",
        params: {
          objectids: [r.objectid],
          property: FUNCTION,
          values: [{ type: "core:Code", value: r.code }],
          evidence: evidenceOf(r),
        },
      })),
    };
    const { changeSet } = (await call("propose", proposal)) as { changeSet: { id: string } };

    // Before the commit the review has every value beside its evidence, its source and its author.
    const draft = `/change-sets/${changeSet.id}`;
    const review = (await request(draft)) as {
      changeSet: { status: string; operations: { params: Record<string, unknown> }[] };
    };
    expect(review.changeSet.status).toBe("validated");
    expect(review.changeSet.operations.map((o) => o.params)).toMatchObject(
      register.map((r) => ({
        objectids: [r.objectid],
        values: [{ value: r.code }],
        evidence: evidenceOf(r),
      })),
    );
    const comparison = (await request(`${draft}/comparison`)) as {
      features: { objectid: string; properties: { property: string; opened: unknown[] }[] }[];
      proposedBy: object[];
    };
    expect(comparison.features.map((f) => f.objectid).sort()).toEqual(
      register.map((r) => r.objectid).sort(),
    );
    expect(comparison.features.flatMap((f) => f.properties.map((p) => p.opened))).toEqual(
      register.map(() => []),
    );
    expect(comparison.proposedBy).toMatchObject([{ kind: "llm", requestedBy: "Rita Reviewer" }]);
    expect(await without()).toEqual(missing);

    // Once the person commits, the values are the register's, and the others still lack theirs.
    await request(`${draft}/commit`, {});
    const after = await functions();
    expect(register.map((r) => after.get(r.objectid))).toEqual(register.map((r) => r.code));
    const listed = new Set(register.map((r) => r.objectid));
    expect(await without()).toEqual(missing.filter((objectid) => !listed.has(objectid)));
    for (const r of register) {
      const [latest] = (await request(`/history?objectid=${r.objectid}`)) as FeatureVersionRecord[];
      expect(latest?.changeSet).toMatchObject({
        committedBy: "Rita Reviewer",
        sources: [{ kind: "dataset", title: "Building register 2026" }],
        evidence: { [FUNCTION]: evidenceOf(r) },
      });
    }
  }, 60_000);
});
