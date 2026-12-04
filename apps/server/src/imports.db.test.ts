/**
 * Roadmap M3 exit check against the dev 3DCityDB: a photogrammetry-derived mesh, packaged as
 * the Blender add-on writes it, becomes a classified, validated, sourced draft, both from the
 * editor (HTTP) and through a model (MCP map_import); a person commits it. Rolled back
 * afterwards. Run with `pnpm test:db`.
 */

import { getFeature, loadRegistry } from "@gromatica/db";
import type { Triangle, Vec3 } from "@gromatica/geometry";
import { photogrammetryHouse, writeGlb } from "@gromatica/geometry/test-support";
import { NO_PROFILE } from "@gromatica/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, type ReadStore } from "./app.ts";
import { createEditing } from "./editing.ts";
import { savepointTransact } from "./transaction.ts";
import { zip } from "./zip-writer.ts";

const configured = process.env.PGHOST !== undefined;
/** An empty lot in the dev data (EPSG:25833), ground at 36 m. */
const ORIGIN: Vec3 = [393200, 5819700, 36];

/** The package for two houses, in the glTF Y-up frame Blender exports. */
function housePackage(): Uint8Array {
  const yUp = ([x, y, z]: Vec3): Vec3 => [x, z, -y];
  const house = (seed: number, dx: number): Triangle[] =>
    photogrammetryHouse({
      width: 10,
      depth: 8,
      eaves: 6,
      ridge: 9,
      overhang: 0.6,
      cell: 0.5,
      noise: 0.03,
      seed,
    }).map((t) => t.map(([x, y, z]) => yUp([x + dx, y, z])) as unknown as Triangle);
  const manifest = {
    format: "gromatica-import-package",
    version: 1,
    crs: "EPSG:25833",
    origin: ORIGIN,
    units: "m",
    source: {
      title: "Photogrammetry block 12, flight 2026-10",
      kind: "import",
      capturedAt: "2026-10-14",
      accuracyMeters: 0.05,
      blenderFile: { name: "block12.blend", sha256: "ab".repeat(32) },
    },
    objects: [{ name: "House.001", node: 0, hint: { class: "Building" } }],
  };
  return zip({
    "manifest.json": new TextEncoder().encode(JSON.stringify(manifest)),
    "geometry.glb": writeGlb([
      { name: "House.001", triangles: house(1, 0) },
      { name: "House.002", triangles: house(2, 14) },
    ]),
  });
}

describe.skipIf(!configured)(
  "M3 exit: a Blender mesh becomes a classified, validated, sourced draft",
  () => {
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

    it("imports from the editor and through MCP, and the person commits", async () => {
      const registry = await loadRegistry(tx);
      let ids = 0;
      const editing = createEditing({
        registry,
        profile: NO_PROFILE,
        transact: savepointTransact(tx),
        // Own prefix and person: database tests run in parallel transactions (see m2-exit).
        newId: () => `00000000-0000-4000-8004-${String(++ids).padStart(12, "0")}`,
        now: () => new Date(Date.UTC(2026, 11, 4, 14, ids)),
      });
      const store = {
        registry,
        srid: 25833,
        profile: NO_PROFILE,
      } as Partial<ReadStore> as ReadStore;
      let suffix = 0;
      const app = createApp({
        version: "test",
        store,
        editing,
        identify: () => "Dora Importer",
        newId: () => `m3exit${String(++suffix).padStart(2, "0")}`,
      });
      const form = (fields: Record<string, string>) => {
        const body = new FormData();
        body.set("package", new File([housePackage()], "block12.zip", { type: "application/zip" }));
        for (const [k, v] of Object.entries(fields)) body.set(k, v);
        return { method: "POST", body };
      };

      // The editor asks what the package holds and what it would become.
      const inspected = (await (await app.request("/imports/inspect", form({}))).json()) as {
        source: { title: string };
        objects: {
          node: number;
          name: string;
          proposal: { objectid: string; closed: boolean; surfaces: Record<string, number> };
        }[];
      };
      expect(inspected.source.title).toBe("Photogrammetry block 12, flight 2026-10");
      expect(inspected.objects.map((o) => o.name)).toEqual(["House.001", "House.002"]);
      const [first] = inspected.objects;
      expect(first?.proposal.closed).toBe(false);
      expect(first?.proposal.surfaces.roof).toBeGreaterThan(0);
      expect(first?.proposal.surfaces["outer-ceiling"]).toBeGreaterThan(0);

      // The person maps the first house at LoD 2.
      const response = await app.request(
        "/imports",
        form({
          mapping: JSON.stringify([{ node: 0, objectid: "groma-m3-exit-01", lod: 2 }]),
          intent: "Import house 1 of block 12",
        }),
      );
      expect(response.status).toBe(200);
      const drafted = (await response.json()) as {
        changeSet: { id: string; status: string };
        findings: unknown[];
        created: string[];
      };
      expect(drafted.findings).toEqual([]);
      expect(drafted.changeSet.status).toBe("validated");
      expect(drafted.created).toEqual(["groma-m3-exit-01"]);

      const sourced = await tx.query<{ kind: string; checksum: string; crs: string }>(
        `select s.kind, s.checksum, s.crs from groma.change_set_source cs
       join groma.source s on s.id = cs.source_id where cs.change_set_id = $1`,
        [drafted.changeSet.id],
      );
      expect(sourced.rows).toEqual([
        {
          kind: "import",
          checksum: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
          crs: "EPSG:25833",
        },
      ]);

      const committed = await editing.commit("Dora Importer", drafted.changeSet.id);
      if (!committed.ok) throw new Error(committed.error);
      const id = committed.value.created.find((c) => c.objectid === "groma-m3-exit-01")?.id;
      const feature = await getFeature(tx, registry, Number(id));
      const surfaceClasses = new Set(
        committed.value.created
          .filter((c) => c.objectid.startsWith("groma-m3-exit-01-"))
          .map((c) => c.objectid.split("-")[4]),
      );
      expect(feature?.className).toBe("bldg:Building");
      expect([...surfaceClasses].sort()).toEqual(["outer", "roof", "wall"]);

      // A model maps the whole package through MCP; the draft waits for the person.
      const mcp = await app.request("/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "map_import",
            arguments: {
              model: { provider: "test", id: "test-model-2" },
              instruction: "Import the photogrammetry houses from block 12.",
              package: Buffer.from(housePackage()).toString("base64"),
            },
          },
        }),
      });
      const { result } = (await mcp.json()) as {
        result: {
          isError?: boolean;
          content: { text: string }[];
          structuredContent: {
            changeSet: { status: string };
            created: string[];
            findings: unknown[];
          };
        };
      };
      expect(result.isError, result.content[0]?.text).toBeUndefined();
      expect(result.structuredContent.changeSet.status).toBe("validated");
      expect(result.structuredContent.created).toHaveLength(2);
      expect(result.structuredContent.findings).toEqual([]);
    }, 120_000);
  },
);
