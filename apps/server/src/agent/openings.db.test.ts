/**
 * Doors and windows a model reads from a photo of a wall through MCP (ADR-0037), against the
 * dev 3DCityDB: `explain` gives the walls, `propose` places the openings through the wall's
 * corners matched in the photo, then moves and removes them, and the person commits. Rolled back afterwards. Run with
 * `pnpm test:db`.
 */

import {
  containedSurfaces,
  featureShell,
  getFeature,
  loadRegistry,
  readStoredTextures,
} from "@epsq/db";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createEditing } from "../editing.ts";
import type { ReadStore } from "../reads.ts";
import { savepointTransact } from "../transaction.ts";

const configured = process.env.PGHOST !== undefined;

interface Wall {
  readonly objectid: string;
  readonly faces: string;
  readonly width: number;
  readonly openings: readonly { objectid: string; kind: string; offset: number; sill: number }[];
}

describe.skipIf(!configured)("MCP openings from a photo", () => {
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

  it("places what a photo of a wall shows, then moves and removes it, as the person commits", async () => {
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      // Own prefix: database tests run in parallel transactions (see m2-exit).
      newId: () => `00000000-0000-4000-8008-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 17, 10, ids)),
    });
    let objectids = 0;
    const app = createApp({
      version: "test",
      store: {
        registry,
        profile: NO_PROFILE,
        getFeature: (id) => getFeature(tx, registry, id),
        surfaces: (id) => containedSurfaces(tx, id),
        shell: (id) => featureShell(tx, id),
        texturesOf: async (objectid) => (await readStoredTextures(tx, [objectid])).stored,
      } as Partial<ReadStore> as ReadStore,
      editing,
      person: "Cleo Planner",
      newId: () => `openings-${++objectids}`,
    });
    const call = async (name: string, args: object) => {
      const response = await app.request("/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
      const { result } = (await response.json()) as {
        result: { isError?: boolean; content: { text: string }[]; structuredContent: unknown };
      };
      if (result.isError) throw new Error(result.content[0]?.text);
      return result.structuredContent;
    };
    const writer = {
      model: { provider: "test", id: "test-model-1" },
      source: { kind: "survey", title: "Photo of the south facade, 17 Dec 2026" },
    };
    const southWall = async (objectid: string, changeSet?: string) => {
      const read = (await call("explain", { objectid, walls: true, changeSet })) as {
        walls: Wall[];
      };
      const wall = read.walls.find((w) => w.faces === "south");
      if (wall === undefined) throw new Error("no south wall");
      return wall;
    };

    // A 10 × 8 m house, 6 m high, committed.
    const house = (await call("propose", {
      ...writer,
      instruction: "Draw the house on the corner lot.",
      intent: "The corner house",
      buildings: [
        {
          footprint: [
            [393400, 5819900],
            [393410, 5819900],
            [393410, 5819908],
            [393400, 5819908],
          ],
          baseHeight: 35,
          eavesHeight: 6,
          roof: "flat",
        },
      ],
    })) as { changeSet: { id: string }; created: string[] };
    const [objectid] = house.created;
    if (objectid === undefined) throw new Error("no house");
    expect((await editing.commit("Cleo Planner", house.changeSet.id)).ok).toBe(true);

    const wall = await southWall(objectid);
    expect(wall).toMatchObject({ width: 10, openings: [] });
    // Its corners in a photo taken square on, 100 px a metre, the base's left end at (50, 650).
    const pixel = ([u, v]: [number, number]) => [50 + 100 * u, 650 - 100 * v];
    const corners: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 6],
      [0, 6],
    ];
    const proposed = (await call("propose", {
      ...writer,
      instruction: "Put in the door and window this photo shows.",
      intent: "The south facade's door and window",
      openings: [
        {
          objectid,
          wall: wall.objectid,
          photo: { points: corners.map((c) => ({ wall: c, image: pixel(c) })) },
          add: [
            {
              kind: "door",
              inPhoto: [pixel([2, 0]), pixel([3, 0]), pixel([3, 2.2]), pixel([2, 2.2])],
            },
            {
              kind: "window",
              inPhoto: [pixel([5, 1]), pixel([6.5, 1]), pixel([6.5, 2.5]), pixel([5, 2.5])],
            },
          ],
        },
      ],
    })) as { changeSet: { id: string; status: string } };
    expect(proposed.changeSet.status).toBe("validated");
    expect((await editing.commit("Cleo Planner", proposed.changeSet.id)).ok).toBe(true);

    expect((await southWall(objectid)).openings).toMatchObject([
      { kind: "door", offset: 2, sill: 0, width: 1, height: 2.2 },
      { kind: "window", offset: 5, sill: 1, width: 1.5, height: 1.5 },
    ]);

    // Asked again: the window goes up in the draft, where explain reads it, and the door goes.
    const [doorId, windowId] = (await southWall(objectid)).openings.map((o) => o.objectid);
    const moved = (await call("propose", {
      ...writer,
      instruction: "Raise the window by 20 cm.",
      intent: "The south facade, corrected",
      openings: [{ objectid, wall: wall.objectid, change: [{ objectid: windowId, sill: 1.2 }] }],
    })) as { changeSet: { id: string } };
    const { id } = moved.changeSet;
    expect((await southWall(objectid)).openings[1]).toMatchObject({ sill: 1 });
    expect((await southWall(objectid, id)).openings).toMatchObject([
      { objectid: doorId, sill: 0 },
      { objectid: windowId, sill: 1.2, height: 1.5 },
    ]);
    await call("propose", {
      ...writer,
      instruction: "And take the door out.",
      changeSet: id,
      openings: [{ objectid, wall: wall.objectid, remove: [doorId] }],
    });
    expect((await editing.commit("Cleo Planner", id)).ok).toBe(true);
    expect((await southWall(objectid)).openings).toMatchObject([
      { objectid: windowId, kind: "window", offset: 5, sill: 1.2, width: 1.5, height: 1.5 },
    ]);
  }, 60_000);
});
