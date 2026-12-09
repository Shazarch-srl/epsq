import type { TexturedPolygon } from "@epsq/db";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { routeTextures, type TextureStore } from "./textures.ts";

const polygon: TexturedPolygon = {
  image: "7",
  rings: [
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 0],
    ],
  ],
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
};
let asked: unknown;
const store: TextureStore = {
  themes: async () => [{ theme: "Facade photos", features: 2 }],
  polygons: async (args) => {
    asked = args;
    return [polygon];
  },
  image: async (id) =>
    id === "7" ? { mediaType: "image/jpeg", bytes: Uint8Array.from([255, 216]) } : undefined,
};
const app = new Hono();
routeTextures(app, store);

describe("texture routes", () => {
  it("lists the themes in use", async () => {
    expect(await (await app.request("/textures/themes")).json()).toEqual([
      { theme: "Facade photos", features: 2 },
    ]);
  });

  it("reads the textured polygons near a point in a theme", async () => {
    const response = await app.request("/textures?near=1,2,3&radius=200&theme=Facade%20photos");
    expect(await response.json()).toEqual([polygon]);
    expect(asked).toEqual({ near: [1, 2, 3], radius: 200, theme: "Facade photos", limit: 500 });
    await app.request("/textures?near=1,2,3&radius=200");
    expect(asked).toMatchObject({ theme: null });
  });

  it("refuses an area it cannot read", async () => {
    for (const query of ["near=1,2&radius=200", "near=1,2,3&radius=9000", "near=1,2,3"]) {
      expect((await app.request(`/textures?${query}`)).status).toBe(400);
    }
  });

  it("serves an image stored in the database, and says when there is none", async () => {
    const image = await app.request("/textures/images/7");
    expect(image.headers.get("content-type")).toBe("image/jpeg");
    expect([...new Uint8Array(await image.arrayBuffer())]).toEqual([255, 216]);
    expect((await app.request("/textures/images/8")).status).toBe(404);
    expect((await app.request("/textures/images/x")).status).toBe(404);
  });
});
