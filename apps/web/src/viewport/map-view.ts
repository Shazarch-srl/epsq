/**
 * Map layers in the 3D view (ADR-0022): each shown imagery layer laid on the shown terrain, or
 * on a plane at its height where there is none, and each shown vector layer's features near
 * what the camera looks at. The last drawn stays until its replacement is ready.
 */
import { type MeshBatch, surfaceMeshBatch, type Vec3 } from "@epsq/geometry";
import { useEffect, useRef, useState } from "react";
import { send } from "../api.ts";
import type { MapLayer, PlacedMapFeatures } from "../api-types.ts";
import {
  type Box,
  boxOf,
  getMapUrl,
  type ImageryService,
  latticeOver,
  placeIn,
  tilesFor,
  tileUrl,
  uvsIn,
  xyzMatrices,
} from "../map-imagery.ts";
import type { Drape, ImageryLayer, TerrainDetail, Viewport } from "./viewport.ts";

/** Pixels along an image's longer side: about 1 m over 2 km, 10 cm close up. */
const IMAGE_SIDE = 2048;
/** Most tiles one image is made of. */
const MAX_TILES = 64;
/** Half the side (m) of the plane imagery lies on where no terrain is shown. */
const PLANE_RADIUS = 1500;
/** The least half side (m) of the finer image around what the camera looks at. */
const CLOSE_RADIUS = 100;
/** Points along a plane's side. */
const PLANE_SIDE = 17;
/** The least distance (m) around the camera's target that vector features are read for. */
const FEATURE_RADIUS = 300;

/** The terrain the view draws now: each shown layer's whole mesh and its detail close up. */
export interface DrawnTerrain {
  readonly id: string;
  readonly whole: MeshBatch;
  readonly detail?: TerrainDetail;
}

export interface MapViewProblem {
  readonly name: string;
  readonly message: string;
}

/**
 * Draw the shown vector layers, and lay out the shown imagery layers for the view to draw with
 * whatever else it lays (facade images); answers what went wrong, if anything, and a retry.
 */
export function useMapLayerView(args: {
  readonly viewportRef: { readonly current: Viewport | undefined };
  readonly layers: readonly MapLayer[];
  readonly hidden: ReadonlySet<string>;
  readonly terrain: readonly DrawnTerrain[];
  readonly view: { readonly target: Vec3; readonly reach: number } | undefined;
  readonly begin: (activity: string) => () => void;
}): {
  imagery: readonly ImageryLayer[];
  problem: MapViewProblem | undefined;
  more: readonly string[];
  retry: () => void;
} {
  const { viewportRef, layers, hidden, terrain, view, begin } = args;
  const [imagery, setImagery] = useState<readonly ImageryLayer[]>([]);
  const [problem, setProblem] = useState<MapViewProblem>();
  const [more, setMore] = useState<readonly string[]>([]);
  const [attempt, setAttempt] = useState(0);
  /**
   * Drapes being made, by surface and layer: an image keeps loading when the view changes
   * meanwhile, and stops only when its surface or layer is no longer drawn.
   */
  const making = useRef(new Map<MeshBatch, Map<string, Making>>());
  /** Drapes made: a surface keeps its own while it exists, shown again at once. */
  const made = useRef(new WeakMap<MeshBatch, Map<string, Drape>>());
  const planes = useRef<{
    key: string;
    whole: MeshBatch;
    close: MeshBatch;
    within: Drape["within"];
  }>(undefined);

  // Imagery: on the terrain shown, or on a plane at the layer's height.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry draws them again.
  useEffect(() => {
    const shown = layers.filter((l) => l.kind !== "vector" && !hidden.has(l.id));
    if (shown.length === 0) {
      for (const byLayer of making.current.values()) for (const m of byLayer.values()) m.stop();
      making.current.clear();
      setImagery([]);
      return;
    }
    let current = true;
    setProblem(undefined);
    const end = begin("Laying map imagery");
    void (async () => {
      const planned: { layer: MapLayer; batch: MeshBatch; within?: Drape["within"] }[] = [];
      for (const layer of shown) {
        if (layer.service === undefined) continue;
        const surfaces =
          layer.draped && terrain.length > 0
            ? terrain.flatMap((t) => [
                { batch: t.whole },
                ...(t.detail === undefined ? [] : [{ batch: t.detail.batch }]),
              ])
            : await planesAt(layer.height);
        if (!current) return;
        planned.push(...surfaces.map((s) => ({ layer, ...s })));
      }
      // Stop what no shown surface needs any more, start what is missing.
      for (const [batch, byLayer] of making.current) {
        for (const [id, m] of byLayer) {
          if (planned.some((p) => p.batch === batch && p.layer.id === id)) continue;
          m.stop();
          byLayer.delete(id);
        }
        if (byLayer.size === 0) making.current.delete(batch);
      }
      const drapes = planned.map(({ layer, batch }): Promise<Drape | undefined> => {
        const ready = made.current.get(batch)?.get(layer.id);
        if (ready !== undefined) return Promise.resolve(ready);
        const byLayer = making.current.get(batch) ?? new Map<string, Making>();
        making.current.set(batch, byLayer);
        const started = byLayer.get(layer.id) ?? startDrape(batch, layer.service as ImageryService);
        byLayer.set(layer.id, started);
        return started.drape.then((drape) => {
          byLayer.delete(layer.id);
          if (byLayer.size === 0 && making.current.get(batch) === byLayer) {
            making.current.delete(batch);
          }
          if (drape !== undefined) {
            const kept = made.current.get(batch) ?? new Map<string, Drape>();
            kept.set(layer.id, drape);
            made.current.set(batch, kept);
          }
          return drape;
        });
      });
      // Each drape shows as soon as it is there: the coarse whole before the detail close up.
      const settled: (Drape | undefined)[] = planned.map(() => undefined);
      const draw = () =>
        setImagery(
          shown.map((layer) => ({
            id: layer.id,
            opacity: layer.opacity,
            drapes: planned.flatMap(({ layer: l, within }, i) => {
              const drape = l.id === layer.id ? settled[i] : undefined;
              if (drape === undefined) return [];
              return [within === undefined ? drape : { ...drape, within }];
            }),
          })),
        );
      await Promise.all(
        drapes.map(async (drape, i) => {
          const { layer, batch } = planned[i] as (typeof planned)[number];
          try {
            settled[i] = await drape;
            if (current && settled[i] !== undefined) draw();
          } catch (error) {
            // A failed drape is tried again at the next change or retry.
            making.current.get(batch)?.delete(layer.id);
            if (!current) return;
            setProblem({
              name: layer.name,
              message: error instanceof Error ? error.message : String(error),
            });
          }
        }),
      );
      if (current && settled.every((d) => d === undefined)) draw();
    })().finally(end);

    /** A plane at `height` around the camera's target, and a finer one close up. */
    async function planesAt(height: number) {
      if (view === undefined) return [];
      const close = Math.max(CLOSE_RADIUS, view.reach);
      const key = `${height}|${view.target.map((c) => Math.round(c / (close / 3))).join(",")}`;
      if (planes.current?.key !== key) {
        const [whole, near] = await Promise.all([
          planeBatch(view.target, PLANE_RADIUS, height),
          planeBatch(view.target, close, height),
        ]);
        if (whole === undefined || near === undefined) return [];
        planes.current = {
          key,
          whole,
          close: near,
          within: { centre: view.target, radius: close },
        };
      }
      const { whole, close: near, within } = planes.current;
      return [{ batch: whole }, { batch: near, within }];
    }
    return () => {
      current = false;
    };
  }, [layers, hidden, terrain, view, begin, attempt]);

  // Stop every image still loading when the view goes.
  useEffect(
    () => () => {
      for (const byLayer of making.current.values()) for (const m of byLayer.values()) m.stop();
    },
    [],
  );

  // Vector layers: their features around what the camera looks at, draped where they say.
  const read = useRef<{ key: string; centre: Vec3; radius: number }>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry reads them again.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === undefined) return;
    const shown = layers.filter((l) => l.kind === "vector" && !hidden.has(l.id));
    if (shown.length === 0 || view === undefined) {
      viewport.showMapFeatures([]);
      read.current = undefined;
      setMore([]);
      return;
    }
    const radius = Math.min(5000, Math.max(FEATURE_RADIUS, 2 * view.reach));
    const under = terrain.at(-1)?.id;
    const key = `${shown.map((l) => `${l.id}:${l.draped}:${l.height}`).join(",")}|${under}|${attempt}`;
    const last = read.current;
    if (
      last !== undefined &&
      last.key === key &&
      distance(last.centre, view.target) < last.radius / 3 &&
      radius <= last.radius
    ) {
      return;
    }
    const controller = new AbortController();
    const end = begin("Loading map layer features");
    void Promise.all(
      shown.map(async (layer) => {
        const near = `near=${view.target.join(",")}&radius=${Math.round(radius)}`;
        const drape = layer.draped && under !== undefined ? `&terrain=${under}` : "";
        const response = await fetch(`/api/map-layers/${layer.id}/features?${near}${drape}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`the EPSq server answered HTTP ${response.status}.`);
        const answer = (await response.json()) as PlacedMapFeatures;
        return { layer, answer };
      }),
    )
      .then((answers) => {
        if (controller.signal.aborted) return;
        const drawn = answers.map(({ layer, answer }) => ({
          layer: layer.id,
          features: answer.features,
        }));
        read.current = { key, centre: view.target, radius };
        viewport.showMapFeatures(drawn);
        setMore(answers.filter((a) => a.answer.more).map((a) => a.layer.name));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setProblem({
          name: "vector layers",
          message: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(end);
    return () => controller.abort();
  }, [layers, hidden, terrain, view, begin, attempt]);

  return { imagery, problem, more, retry: () => setAttempt((n) => n + 1) };
}

/** A drape being made, and how to stop it. */
interface Making {
  readonly drape: Promise<Drape | undefined>;
  readonly stop: () => void;
}

function startDrape(batch: MeshBatch, service: ImageryService): Making {
  const controller = new AbortController();
  const drape = drapeOn(batch, service, controller.signal);
  // Whoever waits for it handles a failure; a stopped one nobody waits for.
  drape.catch(() => undefined);
  return { drape, stop: () => controller.abort() };
}

/** An image of `service` laid on a surface: each vertex placed in it through a lattice. */
async function drapeOn(
  batch: MeshBatch,
  service: ImageryService,
  signal: AbortSignal,
): Promise<Drape | undefined> {
  const { positions, origin } = batch;
  const vertices: Vec3[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    vertices.push([
      (positions[i] ?? 0) + origin[0],
      (positions[i + 1] ?? 0) + origin[1],
      (positions[i + 2] ?? 0) + origin[2],
    ]);
  }
  if (vertices.length === 0) return undefined;
  const lattice = latticeOver(vertices, origin);
  const sent = await send<{ points: Vec3[] }>(
    "POST",
    "/map-layers/lattice",
    { srid: service.srid, points: lattice.points },
    signal,
  );
  if (!sent.ok) throw new Error(sent.message);
  const placed = placeIn(lattice, sent.data.points, vertices);
  const box = boxOf(placed);
  const image = await imageOf(service, box, signal);
  if (image === undefined) return undefined;
  return { batch, uvs: uvsIn(placed, image.box), image: image.canvas };
}

/** The service's image over a box, on a canvas, with the box it covers. */
async function imageOf(
  service: ImageryService,
  box: Box,
  signal: AbortSignal,
): Promise<{ canvas: HTMLCanvasElement; box: Box } | undefined> {
  const [w, h] = [box.maxX - box.minX, box.maxY - box.minY];
  if (!(w > 0 && h > 0)) return undefined;
  if (service.protocol === "wms") {
    const scale = IMAGE_SIDE / Math.max(w, h);
    const [width, height] = [
      Math.max(1, Math.round(w * scale)),
      Math.max(1, Math.round(h * scale)),
    ];
    const bitmap = await bitmapAt(getMapUrl(service, box, width, height), signal);
    const canvas = canvasOf(width, height);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return { canvas, box };
  }
  const matrices = service.protocol === "xyz" ? xyzMatrices() : service.matrices;
  const block = tilesFor(matrices, box, Math.max(w, h) / IMAGE_SIDE, MAX_TILES);
  if (block === undefined) return undefined;
  const { matrix, columns, rows } = block;
  const canvas = canvasOf(
    (columns[1] - columns[0] + 1) * matrix.tileWidth,
    (rows[1] - rows[0] + 1) * matrix.tileHeight,
  );
  const context = canvas.getContext("2d");
  const tiles: Promise<void>[] = [];
  for (let row = rows[0]; row <= rows[1]; row++) {
    for (let column = columns[0]; column <= columns[1]; column++) {
      const [x, y] = [
        (column - columns[0]) * matrix.tileWidth,
        (row - rows[0]) * matrix.tileHeight,
      ];
      tiles.push(
        bitmapAt(tileUrl(service, matrix, column, row), signal).then(
          (bitmap) => {
            context?.drawImage(bitmap, x, y);
            bitmap.close();
          },
          // A tile the service does not have stays empty: the rest still shows.
          () => undefined,
        ),
      );
    }
  }
  await Promise.all(tiles);
  if (signal.aborted) return undefined;
  return { canvas, box: block.box };
}

async function bitmapAt(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  let response: Response;
  try {
    response = await fetch(url, { mode: "cors", signal });
  } catch {
    throw new Error("the map service is not answering, or does not let the editor read it (CORS).");
  }
  if (!response.ok) throw new Error(`the map service answered HTTP ${response.status}.`);
  const type = response.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) {
    throw new Error(
      `the map service answered ${type || "no image"}: ${(await response.text()).slice(0, 200)}`,
    );
  }
  return createImageBitmap(await response.blob());
}

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** A square plane at `height` in the database CRS around an Earth-centred point. */
async function planeBatch(
  centre: Vec3,
  radius: number,
  height: number,
): Promise<MeshBatch | undefined> {
  const toDatabase = await send<{ points: Vec3[] }>("POST", "/transform", {
    to: "database",
    points: [centre],
  });
  const [x, y] = toDatabase.ok ? (toDatabase.data.points[0] ?? []) : [];
  if (x === undefined || y === undefined) return undefined;
  const n = PLANE_SIDE - 1;
  const grid: Vec3[] = [];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      grid.push([x - radius + (2 * radius * i) / n, y - radius + (2 * radius * j) / n, height]);
    }
  }
  const toEcef = await send<{ points: Vec3[] }>("POST", "/transform", { to: "ecef", points: grid });
  if (!toEcef.ok) return undefined;
  const indices: number[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      indices.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
    }
  }
  const points = toEcef.data.points;
  const origin = points[Math.floor(points.length / 2)] ?? centre;
  return surfaceMeshBatch(
    origin,
    { id: 0, objectid: "plane", className: "plane" },
    "plane",
    points,
    indices,
  );
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
