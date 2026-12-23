/**
 * The MCP propose tool against the dev 3DCityDB (ADR-0007, ADR-0014): a model's draft is
 * recorded as the model's work with the person's instruction, and only the person commits it.
 * Rolled back afterwards. Run with `pnpm test:db`.
 */

import { collectCreations, collectEdits } from "@epsq/core";
import {
  containedSurfaces,
  countByClass,
  featureShell,
  getFeature,
  listFeatures,
  loadRegistry,
  readStoredTextures,
  selectFeatures,
} from "@epsq/db";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createEditing } from "../editing.ts";
import type { ReadStore } from "../reads.ts";
import { savepointTransact } from "../transaction.ts";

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
      selectFeatures: (q) => selectFeatures(tx, registry, q),
      getFeature: (id) => getFeature(tx, registry, id),
    } as Partial<ReadStore> as ReadStore;
    const app = createApp({
      version: "test",
      store,
      editing,
      person: "Cleo Planner",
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
    expect(proposed.created).toEqual(["epsq-mcp-test"]);
    expect(proposed.findings).toEqual([]);

    const recorded = await tx.query<{
      kind: string;
      model_id: string;
      params: { instruction: string; requestedBy: string };
    }>(
      `select a.kind, a.model_id, o.params from epsq.operation o
       join epsq.agent a on a.id = o.agent_id where o.change_set_id = $1`,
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
        `update epsq.change_set set status = 'committed', committed_by = (
           select id from epsq.agent where kind = 'llm' and model_id = 'test-model-1'),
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
      "epsq:modelId": "test-model-1",
    });
    expect(prov.value.agent[String(delegation?.["prov:responsible"])]).toMatchObject({
      "prov:type": "prov:Person",
      "prov:label": "Cleo Planner",
    });
    expect(Object.values(prov.value.wasGeneratedBy).length).toBeGreaterThan(0);
  });

  it("splits a part, corrects a roof and merges the pieces back, as the model proposes", async () => {
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      newId: () => `00000000-0000-4000-8004-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 8, 9, ids)),
    });
    const store = {
      registry,
      profile: NO_PROFILE,
      getFeature: (id) => getFeature(tx, registry, id),
      surfaces: (id) => containedSurfaces(tx, id),
      shell: (id) => featureShell(tx, id),
      texturesOf: async (objectid) => (await readStoredTextures(tx, [objectid])).stored,
    } as Partial<ReadStore> as ReadStore;
    let suffix = 0;
    const app = createApp({
      version: "test",
      store,
      editing,
      person: "Cleo Planner",
      newId: () => `mcp-reshape-${++suffix}`,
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
              instruction: "Split the strip where the roof changes, then join it again.",
              intent: "Reshape the strip",
              source: { kind: "survey", title: "Roof survey" },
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

    // A cut across the strip's longest edge, through the middle of its ground.
    const strip = "DEBE3Dd5w5qbmEbx";
    const tall = "DEBE3DljvSo0HgCW";
    const current = await tx.query<{ id: string }>(
      `select id::text from citydb.feature where objectid = $1 and termination_date is null`,
      [strip],
    );
    const surfaces = await containedSurfaces(tx, Number(current.rows[0]?.id));
    const ground = surfaces?.find((s) => s.className === "con:GroundSurface")?.rings[0] ?? [];
    const plan = ground.slice(0, -1).map(([x = 0, y = 0]) => [x, y] as const);
    const [cx, cy] = plan
      .reduce(([sx, sy], [x, y]) => [sx + x, sy + y], [0, 0])
      .map((v) => v / plan.length) as [number, number];
    const edges = plan.map((p, i) => {
      const q = plan[(i + 1) % plan.length] ?? p;
      return [q[0] - p[0], q[1] - p[1]] as const;
    });
    const [dx, dy] = edges.reduce((a, b) =>
      Math.hypot(b[0], b[1]) > Math.hypot(a[0], a[1]) ? b : a,
    );
    const scale = 100 / Math.hypot(dx, dy);
    const cut = [
      [cx - dy * scale, cy + dx * scale],
      [cx + dy * scale, cy - dx * scale],
    ];
    const flat = { roof: "flat", eavesHeight: 5.88 };
    const first = await propose({
      splits: [{ objectid: strip, cut, left: flat, right: { ...flat, eavesHeight: 7 } }],
      roofs: [{ objectid: tall, roof: "gable", eavesHeight: 20, ridgeHeight: 26 }],
    });
    expect(first.changeSet.status).toBe("validated");
    const [piece] = first.created;
    expect(piece).toMatch(/^epsq-mcp-reshape-/);
    expect((await editing.commit("Cleo Planner", first.changeSet.id)).ok).toBe(true);

    // The two pieces share the cut: merged again, the strip continues and the piece ends.
    const second = await propose({
      merges: [{ objectids: [strip, piece], continuing: strip, ...flat }],
    });
    expect(second.changeSet.status).toBe("validated");
    expect((await editing.commit("Cleo Planner", second.changeSet.id)).ok).toBe(true);
    const ended = await tx.query(
      `select 1 from citydb.feature where objectid = $1 and termination_date is null`,
      [piece],
    );
    expect(ended.rows).toEqual([]);
    const lineage = await tx.query<{ objectid: string; derived_from: string }>(
      `select objectid, derived_from from epsq.feature_lineage
        where change_set_id = any($1) order by change_set_id = $2`,
      [[first.changeSet.id, second.changeSet.id], second.changeSet.id],
    );
    expect(lineage.rows).toEqual([
      { objectid: piece, derived_from: strip },
      { objectid: strip, derived_from: piece },
    ]);

    // The two, the strip in its new version, grouped by name; the group refers to their rows.
    const third = await propose({ groups: [{ name: "Strip and tower", members: [strip, tall] }] });
    expect(third.changeSet.status).toBe("validated");
    expect((await editing.commit("Cleo Planner", third.changeSet.id)).ok).toBe(true);
    const [group] = third.created;
    const members = await tx.query<{ objectid: string }>(
      `select m.objectid from citydb.feature g
         join citydb.property p on p.feature_id = g.id and p.name = 'groupMember'
         join citydb.property r on r.parent_id = p.id and r.val_relation_type = 0
         join citydb.feature m on m.id = r.val_feature_id and m.termination_date is null
        where g.objectid = $1 and g.termination_date is null order by p.id`,
      [group],
    );
    expect(members.rows.map((r) => r.objectid)).toEqual([strip, tall]);

    // The tower taken out of the group: the strip stays its only member.
    const fourth = await propose({ groupMembers: [{ group, remove: [tall] }] });
    expect((await editing.commit("Cleo Planner", fourth.changeSet.id)).ok).toBe(true);
    const left = await tx.query<{ objectid: string }>(
      `select m.objectid from citydb.feature g
         join citydb.property p on p.feature_id = g.id and p.name = 'groupMember'
         join citydb.property r on r.parent_id = p.id and r.val_relation_type = 0
         join citydb.feature m on m.id = r.val_feature_id and m.termination_date is null
        where g.objectid = $1 and g.termination_date is null order by p.id`,
      [group],
    );
    expect(left.rows.map((r) => r.objectid)).toEqual([strip]);
  }, 60_000);

  it("refuses to reshape what is not a current feature, before writing anything", async () => {
    const registry = await loadRegistry(tx);
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      newId: () => "00000000-0000-4000-8005-000000000001",
      now: () => new Date(Date.UTC(2026, 11, 8, 10)),
    });
    const store = {
      registry,
      profile: NO_PROFILE,
      getFeature: (id) => getFeature(tx, registry, id),
      surfaces: (id) => containedSurfaces(tx, id),
      shell: (id) => featureShell(tx, id),
      texturesOf: async (objectid) => (await readStoredTextures(tx, [objectid])).stored,
    } as Partial<ReadStore> as ReadStore;
    const app = createApp({
      version: "test",
      store,
      editing,
      person: "Cleo Planner",
      newId: () => "mcp-none",
    });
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
            instruction: "Fix the roof of the shed.",
            intent: "Roof",
            source: { kind: "survey", title: "Roof survey" },
            roofs: [{ objectid: "no-such-feature", roof: "flat", eavesHeight: 3 }],
          },
        },
      }),
    });
    const { result } = (await response.json()) as {
      result: { isError?: boolean; content: { text: string }[] };
    };
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe("roofs[0]: There is no current feature no-such-feature.");
    const drafts = await tx.query(
      `select 1 from epsq.change_set where intent = 'Roof' and status = 'draft'`,
    );
    expect(drafts.rows).toEqual([]);
  });

  it("records where the source states each value the model proposes", async () => {
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      newId: () => `00000000-0000-4000-8005-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 14, 9, ids)),
    });
    const app = createApp({
      version: "test",
      store: { registry, profile: NO_PROFILE } as Partial<ReadStore> as ReadStore,
      editing,
      person: "Cleo Planner",
    });
    const buildings = await tx.query<{ objectid: string }>(
      `select f.objectid from citydb.feature f join citydb.objectclass c on c.id = f.objectclass_id
        where c.classname = 'Building' and f.termination_date is null order by f.objectid limit 2`,
    );
    const [a, b] = buildings.rows.map((r) => r.objectid);
    const set = (objectid: string | undefined, evidence: string) => ({
      name: "set-property",
      params: {
        objectids: [objectid],
        property: "bldg:function",
        values: [{ type: "core:Code", value: "31001_1000" }],
        evidence,
      },
    });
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
            instruction: "Give the buildings without a function the one the register states.",
            intent: "Functions from the register",
            source: { kind: "dataset", title: "Building register 2019" },
            operations: [set(a, "Entry 12: residential"), set(b, "Entry 14: residential")],
          },
        },
      }),
    });
    const { result } = (await response.json()) as {
      result: { isError?: boolean; structuredContent: { changeSet: { id: string } } };
    };
    expect(result.isError).toBeUndefined();
    const recorded = await tx.query<{ evidence: string }>(
      `select params->>'evidence' as evidence from epsq.operation
        where change_set_id = $1 order by seq`,
      [result.structuredContent.changeSet.id],
    );
    expect(recorded.rows).toEqual([
      { evidence: "Entry 12: residential" },
      { evidence: "Entry 14: residential" },
    ]);
  });

  it("grows one draft over two requests, takes back the second, and commits nothing", async () => {
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      newId: () => `00000000-0000-4000-8006-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 14, 10, ids)),
    });
    let objectids = 0;
    const app = createApp({
      version: "test",
      store: {
        registry,
        profile: NO_PROFILE,
        getFeature: (id) => getFeature(tx, registry, id),
      } as Partial<ReadStore> as ReadStore,
      editing,
      person: "Cleo Planner",
      newId: () => `agent-${++objectids}`,
    });
    const call = async (name: string, args: object) => {
      const response = await app.request("/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name,
            arguments: { model: { provider: "test", id: "test-model-1" }, ...args },
          },
        }),
      });
      const { result } = (await response.json()) as {
        result: { isError?: boolean; content: { text: string }[]; structuredContent: never };
      };
      expect(result.isError, result.content[0]?.text).toBeUndefined();
      return result.structuredContent as Record<string, unknown>;
    };
    const source = { kind: "survey", title: "Walk through the park, 14 Dec 2026" };

    const opened = await call("propose", {
      instruction: "Draw the lawn in front of the museum.",
      intent: "The museum lawn",
      source,
      areas: [
        {
          class: "veg:PlantCover",
          outline: [
            [393100, 5819800],
            [393120, 5819800],
            [393120, 5819815],
            [393100, 5819815],
          ],
          height: 34,
        },
      ],
    });
    const id = (opened.changeSet as { id: string }).id;
    expect(opened).toMatchObject({ steps: { from: 1, to: 1 }, created: ["epsq-agent-1"] });

    const grown = await call("propose", {
      instruction: "And the lime tree in its middle.",
      changeSet: id,
      source,
      trees: [
        {
          at: [393110, 5819807],
          baseHeight: 34,
          height: 12,
          trunkDiameter: 0.5,
          crownDiameter: 7,
        },
      ],
    });
    // The tree and its three sizes as attributes.
    expect(grown).toMatchObject({ steps: { from: 2, to: 5 }, created: ["epsq-agent-2"] });

    const read = await call("drafts", { changeSet: id });
    expect(read.steps).toMatchObject([
      { step: 1, operation: "create-feature", features: ["epsq-agent-1"] },
      { step: 2, operation: "create-feature", features: ["epsq-agent-2"] },
      { step: 3, operation: "set-property", property: "veg:height" },
      { step: 4 },
      { step: 5 },
    ]);

    await call("undo", { instruction: "Leave the tree out.", changeSet: id, from: 2 });
    const view = await editing.changeSet(id);
    if (!view.ok) throw new Error(view.error);
    const { operations, status } = view.value.changeSet;
    expect(collectCreations(operations).has("epsq-agent-1")).toBe(true);
    expect(collectCreations(operations).has("epsq-agent-2")).toBe(false);
    expect(collectEdits(operations).get("epsq-agent-2")).toBeUndefined();
    expect(status === "draft" || status === "validated").toBe(true);
    const agents = await tx.query<{ kind: string }>(
      `select distinct a.kind from epsq.operation o join epsq.agent a on a.id = o.agent_id
        where o.change_set_id = $1`,
      [id],
    );
    expect(agents.rows).toEqual([{ kind: "llm" }]);
  });
});
