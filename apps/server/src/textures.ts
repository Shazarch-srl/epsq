/**
 * Textures of the model for the 3D view (ADR-0025): the appearance themes in use, the
 * textured polygons of the features near what the camera looks at in one theme, and their
 * images. Reads only: textures are laid by a change set (`texture-surface`).
 */
import type { TexturedPolygon, Theme } from "@epsq/db";
import type { Vec3 } from "@epsq/geometry";
import type { Hono } from "hono";

/** What the texture routes need from the database; injected so they are testable without one. */
export interface TextureStore {
  themes(): Promise<Theme[]>;
  /** Of at most `limit` top-level features within `radius` metres of `near` (EPSG:4978). */
  polygons(args: {
    readonly near: Vec3;
    readonly radius: number;
    readonly theme: string | null;
    readonly limit: number;
  }): Promise<TexturedPolygon[]>;
  /** Undefined when there is no such image, or only its URI is stored. */
  image(
    id: string,
  ): Promise<{ readonly mediaType: string; readonly bytes: Uint8Array } | undefined>;
}

/** Widest area (m from the camera's target) and most features one read covers. */
const MAX_RADIUS = 2000;
const MAX_FEATURES = 500;

export function routeTextures(app: Hono, store: TextureStore) {
  app.get("/textures/themes", async (c) => c.json(await store.themes()));

  // `theme` absent reads appearances without a theme.
  app.get("/textures", async (c) => {
    const near = (c.req.query("near") ?? "").split(",").map(Number);
    const radius = Number(c.req.query("radius"));
    const limit = Number(c.req.query("limit") ?? MAX_FEATURES);
    const valid =
      near.length === 3 &&
      near.every(Number.isFinite) &&
      radius > 0 &&
      radius <= MAX_RADIUS &&
      Number.isInteger(limit) &&
      limit > 0 &&
      limit <= MAX_FEATURES;
    if (!valid) {
      return c.json(
        {
          error: `Give \`near\` (x,y,z in EPSG:4978), \`radius\` up to ${MAX_RADIUS} m and at most ${MAX_FEATURES} as \`limit\`.`,
        },
        400,
      );
    }
    const polygons = await store.polygons({
      near: near as unknown as Vec3,
      radius,
      theme: c.req.query("theme") ?? null,
      limit,
    });
    return c.json(polygons);
  });

  app.get("/textures/images/:id", async (c) => {
    const id = c.req.param("id");
    const image = /^\d{1,18}$/.test(id) ? await store.image(id) : undefined;
    if (image === undefined) {
      return c.json({ error: "No texture image with this id is stored in the database." }, 404);
    }
    // A texture image never changes: a new texture is a new image.
    return c.body(new Uint8Array(image.bytes), 200, {
      "content-type": image.mediaType,
      "cache-control": "private, max-age=31536000, immutable",
    });
  });
}
