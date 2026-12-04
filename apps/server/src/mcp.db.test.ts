/**
 * The MCP propose tool against the dev 3DCityDB (ADR-0007, ADR-0014): a model's draft is
 * recorded as the model's work with the person's instruction, and only the person commits it.
 * Rolled back afterwards. Run with `pnpm test:db`.
 */
import {
  countByClass,
  getFeature,
  listFeatures,
  loadRegistry,
  selectFeatures,
} from "@gromatica/db";
import { NO_PROFILE } from "@gromatica/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, type ReadStore } from "./app.ts";
import { createEditing } from "./editing.ts";
import { savepointTransact } from "./transaction.ts";

const configured = process.env.PGHOST !== undefined;

describe.skipIf(!configured)("MCP propose", () => {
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

  it("drafts a building as the model's work, which only the person can commit", async () => {
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      // Own prefix and person: database tests run in parallel transactions (see m2-exit).
      newId: () => `00000000-0000-4000-8003-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 4, 13, ids)),
    });
    const store = {
      registry,
      profile: NO_PROFILE,
      countByClass: () => countByClass(tx),
      listFeatures: (q) => listFeatures(tx, q),
      selectFeatures: (q) => selectFeatures(tx, q),
      getFeature: (id) => getFeature(tx, registry, id),
    } as Partial<ReadStore> as ReadStore;
    const app = createApp({
      version: "test",
      store,
      editing,
      identify: () => "Cleo Planner",
      newId: () => "mcp-test",
    });
    const instruction = "Add a small gabled shed on the empty lot at 393100, 5819800.";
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
            instruction,
            intent: "Add the garden shed",
            source: { kind: "llm", title: "Instruction to the assistant" },
            buildings: [
              {
                footprint: [
                  [393100, 5819800],
                  [393106, 5819800],
                  [393106, 5819804],
                  [393100, 5819804],
                ],
                baseHeight: 36,
                eavesHeight: 2.5,
                roof: "gable",
                ridgeHeight: 4,
              },
            ],
          },
        },
      }),
    });
    const { result } = (await response.json()) as {
      result: {
        isError?: boolean;
        structuredContent: {
          changeSet: { id: string; status: string };
          created: string[];
          findings: unknown[];
        };
      };
    };
    expect(result.isError).toBeUndefined();
    const proposed = result.structuredContent;
    expect(proposed.changeSet.status).toBe("validated");
    expect(proposed.created).toEqual(["gromatica-mcp-test"]);
    expect(proposed.findings).toEqual([]);

    const recorded = await tx.query<{
      kind: string;
      model_id: string;
      params: { instruction: string; requestedBy: string };
    }>(
      `select a.kind, a.model_id, o.params from groma.operation o
       join groma.agent a on a.id = o.agent_id where o.change_set_id = $1`,
      [proposed.changeSet.id],
    );
    expect(recorded.rows).toEqual([
      expect.objectContaining({
        kind: "llm",
        model_id: "test-model-1",
        params: expect.objectContaining({ instruction, requestedBy: "Cleo Planner" }),
      }),
    ]);

    // The ledger refuses a model as committer even if code tried (ADR-0007)...
    await tx.query("savepoint refuse");
    await expect(
      tx.query(
        `update groma.change_set set status = 'committed', committed_by = (
           select id from groma.agent where kind = 'llm' and model_id = 'test-model-1'),
           committed_at = now() where id = $1`,
        [proposed.changeSet.id],
      ),
    ).rejects.toThrow();
    await tx.query("rollback to savepoint refuse");
    // ...and the person commits it.
    const committed = await editing.commit("Cleo Planner", proposed.changeSet.id);
    expect(committed.ok).toBe(true);

    // PROV says who did what: the model drafted for Cleo, who committed.
    const prov = await editing.prov({ changeSetId: proposed.changeSet.id });
    if (!prov.ok) throw new Error(prov.error);
    const [delegation] = Object.values(prov.value.actedOnBehalfOf);
    expect(prov.value.agent[String(delegation?.["prov:delegate"])]).toMatchObject({
      "prov:type": "prov:SoftwareAgent",
      "gromatica:modelId": "test-model-1",
    });
    expect(prov.value.agent[String(delegation?.["prov:responsible"])]).toMatchObject({
      "prov:type": "prov:Person",
      "prov:label": "Cleo Planner",
    });
    expect(Object.values(prov.value.wasGeneratedBy).length).toBeGreaterThan(0);
  });
});
