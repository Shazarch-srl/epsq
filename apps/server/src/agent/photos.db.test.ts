/**
 * A photo attached in the Assistant (ADR-0037), against the dev 3DCityDB: once the model reads
 * a wall's openings from it, it stays on that wall as a source of the draft, once. Then a
 * straight image of the wall is laid as a texture and taken off (ADR-0025). The calls are those
 * a model makes, from a script. Rolled back afterwards. Run with `pnpm test:db`.
 */
import {
  addFacadeImage,
  containedSurfaces,
  facadeImageBytes,
  featureShell,
  getFeature,
  listFacadeImages,
  loadRegistry,
  readStoredTextures,
  transformBetween,
  transformPoints,
} from "@epsq/db";
import { buildBuilding, toFootprint, type Vec3 } from "@epsq/geometry";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createEditing } from "../editing.ts";
import { encodeImage } from "../images.ts";
import type { MapLayerStore } from "../map-layers.ts";
import type { ChatProvider } from "../model-providers.ts";
import type { ReadStore } from "../reads.ts";
import { savepointTransact } from "../transaction.ts";

const configured = process.env.PGHOST !== undefined;
const PERSON = "Cleo Planner";
const ID = "epsq-test-photo-kept";
const SOUTH = `${ID}-wall-1`;
const THEME = "Facade photos";
const [X, Y, BASE] = [393500, 5819900, 35];
/** The photo's bytes: 1400 × 1000 px, grey. */
const JPEG = Buffer.from(
  encodeImage(
    { width: 1400, height: 1000, data: new Uint8ClampedArray(1400 * 1000 * 4).fill(200) },
    true,
  ).bytes,
);

describe.skipIf(!configured)("a photo given with a request", () => {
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

  it("stays on its wall as a source of the draft, and a straight one becomes a texture", async () => {
    const registry = await loadRegistry(tx);
    let ids = 0;
    const editing = createEditing({
      registry,
      profile: NO_PROFILE,
      transact: savepointTransact(tx),
      // Own prefix: database tests run in parallel transactions (see m2-exit).
      newId: () => `00000000-0000-4000-8009-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2100, 0, 1, 10, ids)),
    });
    /** What the model calls next; answered with what the tool said. */
    let next: { name: string; args: Record<string, unknown> } | undefined;
    let answer = "";
    const provider: ChatProvider = {
      provider: "test",
      model: "test-model-1",
      turn: async ({ messages }) => {
        const last = messages.at(-1);
        if (last?.role === "tool") answer = last.results[0]?.content ?? "";
        const call = next;
        next = undefined;
        return call === undefined
          ? { ok: true, text: "Done.", calls: [] }
          : { ok: true, calls: [{ id: "1", ...call }] };
      },
    };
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
        transform: (points, direction) => transformPoints(tx, points, direction),
      } as Partial<ReadStore> as ReadStore,
      mapLayers: {
        facadeImages: (surface) => listFacadeImages(tx, surface === undefined ? {} : { surface }),
        facadeImage: (id) => facadeImageBytes(tx, id),
        addFacadeImage: (image) => addFacadeImage(tx, image),
      } as Partial<MapLayerStore> as MapLayerStore,
      editing,
      person: PERSON,
      newId: () => `photo-${++objectids}`,
      assistant: () => ({ ok: true, value: provider }),
    });
    /** Ask the Assistant, whose model makes one call; what the tool answered. */
    const ask = async (name: string, args: Record<string, unknown>, photos: object[] = []) => {
      next = { name, args };
      const response = await app.request("/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ instruction: "As this photo shows.", photos }),
      });
      await response.text();
      return JSON.parse(answer);
    };

    // A 12 × 8 m house, 6 m high, committed.
    const footprint = toFootprint([
      [X, Y],
      [X + 12, Y],
      [X + 12, Y + 8],
      [X, Y + 8],
    ]);
    if (!footprint.ok) throw new Error("bad footprint");
    const built = buildBuilding({
      objectid: ID,
      footprint: footprint.footprint,
      baseHeight: BASE,
      eavesHeight: 6,
      lod: 2,
      roof: { type: "flat" },
    });
    if (!built.ok) throw new Error("bad building");
    const house = must(await editing.create(PERSON, "The house")).changeSet.id;
    const survey = must(await editing.createSource(PERSON, { kind: "manual", title: "test" }));
    must(await editing.addSource(PERSON, house, survey.id));
    must(await editing.append(PERSON, house, "create-feature", { feature: built.feature }));
    must(await editing.validate(PERSON, house));
    must(await editing.commit(PERSON, house));

    // The photo, taken square on: 100 px a metre, the wall's left end at the base at (100, 900).
    const pixel = ([u, v]: [number, number]) => [100 + 100 * u, 900 - 100 * v];
    const corners: [number, number][] = [
      [0, 0],
      [12, 0],
      [12, 6],
      [0, 6],
    ];
    const photo = {
      name: "south.jpg",
      type: "image/jpeg",
      data: JPEG.toString("base64"),
      width: 1400,
      height: 1000,
    };
    const window = (u: number) => ({
      kind: "window",
      inPhoto: (
        [
          [u, 1],
          [u + 1, 1],
          [u + 1, 2],
          [u, 2],
        ] as [number, number][]
      ).map(pixel),
    });
    const openings = (u: number) => [
      {
        objectid: ID,
        wall: SOUTH,
        photo: { number: 1, points: corners.map((c) => ({ wall: c, image: pixel(c) })) },
        add: [window(u)],
      },
    ];
    const intent = "The south windows";
    const first = await ask("propose", { intent, openings: openings(2) }, [photo]);
    expect(first).toMatchObject({
      changeSet: { status: "validated" },
      imagesKept: [{ name: "south.jpg", wall: SOUTH }],
    });
    const changeSet: string = first.changeSet.id;

    // The photo is the draft's only source, on its wall, where the points put it.
    const [kept, ...others] = await listFacadeImages(tx, { surface: SOUTH });
    if (kept === undefined) throw new Error("no photo kept");
    expect(others).toEqual([]);
    expect(kept).toMatchObject({ name: "south", width: 1400, addedBy: PERSON });
    expect(kept.source).toMatchObject({ kind: "survey", title: "south.jpg" });
    expect(must(await editing.changeSet(changeSet)).changeSet.sourceIds).toEqual([kept.source.id]);
    expect(Buffer.from((await facadeImageBytes(tx, kept.id))?.bytes ?? [])).toEqual(JPEG);
    const [origin] = await transformBetween(tx, [kept.points[0]?.at as Vec3], 4978, "database");
    expect(origin?.[0]).toBeCloseTo(X, 2);
    expect(origin?.[1]).toBeCloseTo(Y, 2);
    expect(origin?.[2]).toBeCloseTo(BASE, 2);

    // Read again for another window, it is not kept twice.
    await ask("propose", { changeSet, openings: openings(6) }, [photo]);
    expect(await listFacadeImages(tx, { surface: SOUTH })).toHaveLength(1);
    must(await editing.commit(PERSON, changeSet));

    // Square on, it is straight: explain says so, and it can be laid as a texture, then taken off.
    const south = async (draft?: string) => {
      const read = await ask("explain", { objectid: ID, walls: true, changeSet: draft });
      return read.walls.find((w: { objectid: string }) => w.objectid === SOUTH);
    };
    expect(await south()).toMatchObject({
      images: [{ id: kept.id, name: "south", straight: true }],
      textures: [],
    });
    const texture = { objectid: ID, wall: SOUTH, theme: THEME };
    const laid = await ask("propose", {
      intent: "The south texture",
      textures: [{ ...texture, image: kept.id }],
    });
    expect((await south(laid.changeSet.id)).textures).toEqual([THEME]);
    expect((await south()).textures).toEqual([]);
    must(await editing.commit(PERSON, laid.changeSet.id));
    expect((await south()).textures).toEqual([THEME]);

    const off = await ask("propose", {
      intent: "Without the south texture",
      source: { id: survey.id },
      textures: [{ ...texture, remove: true }],
    });
    must(await editing.commit(PERSON, off.changeSet.id));
    expect((await south()).textures).toEqual([]);

    // Taken at an angle, another photo is straightened: the copy is laid, derived from it.
    const angled = [
      [100, 900],
      [1300, 800],
      [1300, 300],
      [100, 200],
    ];
    const street = {
      ...photo,
      name: "street.jpg",
      data: Buffer.from(
        encodeImage(
          { width: 1400, height: 1000, data: new Uint8ClampedArray(1400 * 1000 * 4).fill(90) },
          true,
        ).bytes,
      ).toString("base64"),
    };
    const straightened = await ask(
      "propose",
      {
        intent: "The south texture from the street",
        textures: [
          {
            ...texture,
            photo: { number: 1, points: corners.map((wall, i) => ({ wall, image: angled[i] })) },
          },
        ],
      },
      [street],
    );
    expect(straightened.imagesKept).toEqual([{ name: "street, rectified", wall: SOUTH }]);
    // Stored in one transaction, they share their time: found by name, not by order.
    const images = await listFacadeImages(tx, { surface: SOUTH });
    const from = images.find((i) => i.name === "street");
    const copy = images.find((i) => i.name === "street, rectified");
    expect(from).toMatchObject({ name: "street", source: { kind: "survey" } });
    expect(copy).toMatchObject({
      name: "street, rectified",
      source: { kind: "derived", uri: `epsq:facade_image:${from?.id}` },
    });
    must(await editing.commit(PERSON, straightened.changeSet.id));
    const after = await south();
    expect(after.textures).toEqual([THEME]);
    expect(
      Object.fromEntries(
        after.images.map((i: { name: string; straight: boolean }) => [i.name, i.straight]),
      ),
    ).toEqual({ south: true, street: false, "street, rectified": true });
  }, 60_000);
});

/** The editing API's value, or a thrown error. */
function must<T>(outcome: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
  return outcome.value;
}
