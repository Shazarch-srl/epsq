import type { FacadeImage, MapLayer, NewFacadeImage, NewMapLayer } from "@epsq/db";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { type MapLayerStore, routeMapLayers } from "./map-layers.ts";

const ID = "00000000-0000-4000-8000-0000000000a1";
const PHOTO = "00000000-0000-4000-8000-0000000000b2";
const added: NewMapLayer[] = [];
const images: NewFacadeImage[] = [];
let near: unknown[] = [];
const store: MapLayerStore = {
  list: async () => [],
  add: async (layer) => {
    if (layer.kind === "vector" && layer.name === "Refused") throw new Error("invalid GeoJSON");
    added.push(layer);
    return { id: ID, name: layer.name } as MapLayer;
  },
  display: async (id, display) => (id === ID ? ({ id, ...display } as MapLayer) : undefined),
  retire: async (id) => id === ID,
  featuresNear: async (id, point, radius, terrain) => {
    near = [point, radius, terrain];
    return id === ID ? { features: [], more: false } : undefined;
  },
  properties: async (id, index) => (id === ID && index === 0 ? { plot: "12/3" } : undefined),
  knownSrid: async (srid) => srid === 25833 || srid === 4326,
  fromEcef: async (points) => points.map(([x, y]) => [x, y, 0]),
  heights: async (point) => ({ at: point, databaseSrid: 25833, terrains: [], references: [] }),
  facadeImages: async (surface) =>
    surface === "DEBE_wall"
      ? [{ id: PHOTO, source: { capturedAt: "2026-05-04" } } as unknown as FacadeImage]
      : [],
  addFacadeImage: async (image) => {
    images.push(image);
    return { id: ID, name: image.name } as FacadeImage;
  },
  facadeImage: async (id) =>
    id === ID ? { mediaType: "image/png", bytes: Uint8Array.from([1, 2]) } : undefined,
  setFacadePoints: async (id, points) => (id === ID ? ({ id, points } as FacadeImage) : undefined),
  retireFacadeImage: async (id) => id === ID,
};

function app(person: string | undefined, readOnly?: string) {
  const hono = new Hono();
  routeMapLayers(hono, store, { identify: () => person, readOnly });
  return hono;
}

const json = (body: unknown, method = "POST") => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const vector = {
  kind: "vector",
  name: "Plots",
  srid: 25833,
  file: { name: "plots.geojson", sha256: "b".repeat(64) },
  features: [{ geometry: { type: "Point", coordinates: [1, 2] }, properties: {} }],
};

describe("map layer routes", () => {
  it("stores a vector file's features with the file as the source", async () => {
    const response = await app("Ada").request("/map-layers", json(vector));
    expect(response.status).toBe(200);
    expect(added.at(-1)).toMatchObject({
      kind: "vector",
      srid: 25833,
      person: "Ada",
      source: { title: "plots.geojson", checksum: `sha256:${"b".repeat(64)}`, crs: "EPSG:25833" },
    });
  });

  it("links a service with its URL as the source", async () => {
    const service = { url: "https://example.test/wms", layer: "dop", srid: 25833 };
    const body = {
      kind: "wms",
      name: "TrueDOP",
      title: "TrueDOP 2024",
      service,
      license: "dl-de/zero-2-0",
    };
    expect((await app("Ada").request("/map-layers", json(body))).status).toBe(200);
    expect(added.at(-1)).toMatchObject({
      kind: "wms",
      service,
      source: {
        title: "TrueDOP 2024",
        uri: service.url,
        license: "dl-de/zero-2-0",
        crs: "EPSG:25833",
      },
    });
    const ftp = { ...body, service: { url: "ftp://example.test" } };
    expect((await app("Ada").request("/map-layers", json(ftp))).status).toBe(400);
  });

  it("refuses what it cannot store, and says why", async () => {
    const write = (body: unknown) => app("Ada").request("/map-layers", json(body));
    expect((await write({ ...vector, file: undefined })).status).toBe(400);
    expect((await write({ ...vector, features: [] })).status).toBe(400);
    expect((await write({ ...vector, kind: "kml" })).status).toBe(400);
    expect((await write({ ...vector, display: { opacity: 0 } })).status).toBe(400);
    const unknown = await write({ ...vector, srid: 999999 });
    expect(unknown.status).toBe(422);
    const refused = await write({ ...vector, name: "Refused" });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({
      error: "The file's geometries cannot be stored: invalid GeoJSON.",
    });
  });

  it("lets only a person change, and nobody on a read-only database", async () => {
    expect((await app(undefined).request("/map-layers", json(vector))).status).toBe(401);
    expect((await app("Ada", "reader").request("/map-layers", json(vector))).status).toBe(403);
    const patch = json({ opacity: 0.5 }, "PATCH");
    expect((await app(undefined).request(`/map-layers/${ID}`, patch)).status).toBe(401);
  });

  it("changes the display settings and retires a layer", async () => {
    const patch = await app("Ada").request(
      `/map-layers/${ID}`,
      json({ draped: false, height: 34 }, "PATCH"),
    );
    expect(await patch.json()).toEqual({ id: ID, draped: false, height: 34 });
    const bad = await app("Ada").request(`/map-layers/${ID}`, json({ position: 1.5 }, "PATCH"));
    expect(bad.status).toBe(400);
    expect((await app("Ada").request(`/map-layers/${ID}/retire`, { method: "POST" })).status).toBe(
      200,
    );
    expect((await app("Ada").request("/map-layers/x/retire", { method: "POST" })).status).toBe(404);
  });

  it("answers features near a point and a feature's attributes", async () => {
    const ok = await app(undefined).request(
      `/map-layers/${ID}/features?near=1,2,3&radius=200&terrain=${ID}`,
    );
    expect(ok.status).toBe(200);
    expect(near).toEqual([[1, 2, 3], 200, ID]);
    expect(
      (await app(undefined).request(`/map-layers/${ID}/features?near=1,2&radius=200`)).status,
    ).toBe(400);
    expect(
      (await app(undefined).request(`/map-layers/${ID}/features?near=1,2,3&radius=9000`)).status,
    ).toBe(400);
    expect(await (await app(undefined).request(`/map-layers/${ID}/features/0`)).json()).toEqual({
      plot: "12/3",
    });
    expect((await app(undefined).request(`/map-layers/${ID}/features/7`)).status).toBe(404);
  });

  it("puts a lattice in a service's CRS, and gives heights at a point", async () => {
    const lattice = await app(undefined).request(
      "/map-layers/lattice",
      json({ srid: 4326, points: [[1, 2, 3]] }),
    );
    expect(await lattice.json()).toEqual({ points: [[1, 2, 0]] });
    const unknown = await app(undefined).request(
      "/map-layers/lattice",
      json({ srid: 1, points: [] }),
    );
    expect(unknown.status).toBe(422);
    const heights = await app(undefined).request("/heights", json({ point: [1, 2, 3] }));
    expect(await heights.json()).toMatchObject({ at: [1, 2, 3], databaseSrid: 25833 });
    expect((await app(undefined).request("/heights", json({ point: [1, 2] }))).status).toBe(400);
  });
});

describe("facade image routes", () => {
  const facade = {
    name: "Courtyard facade",
    surface: "DEBE_wall",
    width: 100,
    height: 80,
    file: { name: "facade.png", sha256: "c".repeat(64) },
    points: [
      { image: [0, 80], at: [1, 2, 3] },
      { image: [100, 0], at: [4, 5, 6] },
    ],
  };
  const form = (fields: unknown, type = "image/png") => {
    const body = new FormData();
    body.set("image", new File([Uint8Array.from([1, 2, 3])], "facade.png", { type }));
    body.set("facade", JSON.stringify(fields));
    return { method: "POST", body };
  };

  it("stores an image laid on a surface as a survey of it", async () => {
    const response = await app("Ada").request("/facade-images", form(facade));
    expect(response.status).toBe(200);
    expect(images.at(-1)).toMatchObject({
      surface: "DEBE_wall",
      mediaType: "image/png",
      person: "Ada",
      source: { kind: "survey", title: "facade.png" },
    });
    expect([...(images.at(-1)?.image ?? [])]).toEqual([1, 2, 3]);
  });

  it("stores a rectified copy as derived from the photo laid on the same surface", async () => {
    const rectified = { ...facade, rectifiedFrom: PHOTO };
    expect((await app("Ada").request("/facade-images", form(rectified))).status).toBe(200);
    expect(images.at(-1)?.source).toEqual({
      kind: "derived",
      title: "facade.png",
      checksum: `sha256:${"c".repeat(64)}`,
      uri: `epsq:facade_image:${PHOTO}`,
      capturedAt: "2026-05-04",
    });
    const elsewhere = { ...rectified, surface: "DEBE_other" };
    expect((await app("Ada").request("/facade-images", form(elsewhere))).status).toBe(422);
  });

  it("refuses an image without enough points, or of another type", async () => {
    const one = { ...facade, points: facade.points.slice(0, 1) };
    expect((await app("Ada").request("/facade-images", form(one))).status).toBe(400);
    expect((await app("Ada").request("/facade-images", form(facade, "image/gif"))).status).toBe(
      422,
    );
    expect((await app(undefined).request("/facade-images", form(facade))).status).toBe(401);
  });

  it("serves the image, matches its points anew and retires it", async () => {
    const image = await app(undefined).request(`/facade-images/${ID}/image`);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect([...new Uint8Array(await image.arrayBuffer())]).toEqual([1, 2]);
    const points = await app("Ada").request(
      `/facade-images/${ID}/points`,
      json({ points: facade.points }, "PUT"),
    );
    expect(points.status).toBe(200);
    const bad = await app("Ada").request(
      `/facade-images/${ID}/points`,
      json({ points: [] }, "PUT"),
    );
    expect(bad.status).toBe(400);
    expect(
      (await app("Ada").request(`/facade-images/${ID}/retire`, { method: "POST" })).status,
    ).toBe(200);
  });
});
