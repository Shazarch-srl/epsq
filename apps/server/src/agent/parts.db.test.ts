/**
 * Parts a model adds to a current building through MCP `propose` (ADR-0020, ADR-0036), against
 * the dev 3DCityDB: written as the editor's part tool writes them, and committed by the
 * person. Rolled back afterwards. Run with `pnpm test:db`.
 */

import { buildingPartsSource, getFeature, loadRegistry } from "@epsq/db";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createEditing } from "../editing.ts";
import type { ReadStore } from "../reads.ts";
import { savepointTransact } from "../transaction.ts";

const configured = process.env.PGHOST !== undefined;

describe.skipIf(!configured)("MCP propose parts", () => {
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

  it("adds parts to a committed building over two requests, which the person commits", async () => {
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      // Own prefix: database tests run in parallel transactions (see m2-exit).
      newId: () => `00000000-0000-4000-8007-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 17, 9, ids)),
    });
    let objectids = 0;
    const app = createApp({
      version: "test",
      store: {
        registry,
        profile: NO_PROFILE,
        getFeature: (id) => getFeature(tx, registry, id),
        buildingParts: (id) => buildingPartsSource(tx, registry, id),
      } as Partial<ReadStore> as ReadStore,
      editing,
      person: "Cleo Planner",
      newId: () => `parts-${++objectids}`,
    });
    const propose = async (args: object) => {
      const response = await app.request("/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "propose",
            arguments: {
              model: { provider: "test", id: "test-model-1" },
              source: { kind: "survey", title: "Courtyard survey, 17 Dec 2026" },
              ...args,
            },
          },
        }),
      });
      const { result } = (await response.json()) as {
        result: {
          isError?: boolean;
          content: { text: string }[];
          structuredContent: { changeSet: { id: string; status: string }; created: string[] };
        };
      };
      if (result.isError) throw new Error(result.content[0]?.text);
      return result.structuredContent;
    };

    // A 10 × 10 m house, committed, then two wings on its east wall.
    const house = await propose({
      instruction: "Draw the house on the corner lot.",
      intent: "The corner house",
      buildings: [
        {
          footprint: [
            [393300, 5819900],
            [393310, 5819900],
            [393310, 5819910],
            [393300, 5819910],
          ],
          baseHeight: 35,
          eavesHeight: 8,
          roof: "flat",
        },
      ],
    });
    const [objectid] = house.created;
    expect((await editing.commit("Cleo Planner", house.changeSet.id)).ok).toBe(true);

    const wing = (y: number) => ({
      objectid,
      footprint: [
        [393310, y],
        [393314, y],
        [393314, y + 4],
        [393310, y + 4],
      ],
      baseHeight: 35,
      eavesHeight: 4,
      roof: "shed",
      ridgeHeight: 5,
    });
    const first = await propose({
      instruction: "Add the workshop on the east side.",
      intent: "The workshop and the garage",
      parts: [wing(5819900)],
    });
    expect(first.changeSet.status).toBe("validated");
    expect(first.created).toEqual(["epsq-parts-2"]);
    const second = await propose({
      instruction: "And the garage beside it.",
      changeSet: first.changeSet.id,
      parts: [wing(5819905)],
    });
    expect(second.changeSet.status).toBe("validated");
    expect(second.created).toEqual(["epsq-parts-3"]);
    expect((await editing.commit("Cleo Planner", first.changeSet.id)).ok).toBe(true);

    const parts = await tx.query<{ objectid: string }>(
      `select p.objectid from citydb.feature b
         join citydb.property r on r.feature_id = b.id and r.name = 'buildingPart'
         join citydb.feature p on p.id = r.val_feature_id and p.termination_date is null
        where b.objectid = $1 and b.termination_date is null order by p.objectid`,
      [objectid],
    );
    expect(parts.rows.map((r) => r.objectid)).toEqual([
      "epsq-parts-2",
      "epsq-parts-2-main",
      "epsq-parts-3",
    ]);
  }, 60_000);
});
