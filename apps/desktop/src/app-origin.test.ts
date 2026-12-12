import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SETTINGS_URL } from "../../web/src/desktop-types.ts";
import { projectOrigin, routeOf, START_ORIGIN } from "./app-origin.ts";

const build = join("/", "epsq", "web");
const web = { build };
const id = "0f8e2c1a-7b6d-4c3e-9a10-5e4f3d2c1b0a";
const open = { id, origin: "http://127.0.0.1:52171", token: "secret" };
const route = (path: string, origin = projectOrigin(id)) =>
  routeOf(new URL(`${origin}${path}`), web, open);

describe("routeOf", () => {
  it("forwards the open project's API to its server with its secret, without the prefix", () => {
    expect(route("/api/features?limit=5")).toEqual({
      api: `${open.origin}/features?limit=5`,
      token: "secret",
    });
    expect(route("/api")).toMatchObject({ api: `${open.origin}/` });
  });

  it("refuses the API from another project's origin or from the start screen", () => {
    expect(route("/api/features", projectOrigin("another"))).toEqual({
      refused: "This project is not open.",
    });
    expect(route("/api/features", START_ORIGIN)).toMatchObject({ refused: expect.any(String) });
    expect(routeOf(new URL(`${projectOrigin(id)}/api/me`), web, undefined)).toMatchObject({
      refused: expect.any(String),
    });
  });

  it("serves the editor's files from its build", () => {
    expect(route("/assets/index-1a2b.js")).toEqual({
      file: join(build, "assets", "index-1a2b.js"),
    });
  });

  it("serves the editor on a project's origin and the start screen on its own", () => {
    expect(route("/")).toEqual({ file: join(build, "index.html") });
    expect(route("/features/42")).toEqual({ file: join(build, "index.html") });
    expect(route("/", START_ORIGIN)).toEqual({ file: join(build, "start.html") });
    expect(routeOf(new URL(SETTINGS_URL), { build }, open)).toEqual({
      file: join(build, "start.html"),
    });
  });

  it("does not take a path for the API that only starts like it", () => {
    expect(route("/apiary.png")).toEqual({ file: join(build, "apiary.png") });
  });

  it("refuses a path that climbs out of the build", () => {
    expect(route("/..%2F..%2Fetc%2Fpasswd.txt")).toEqual({ refused: "Not found." });
  });

  it("serves the editor's sources from Vite in development, and the API as ever", () => {
    const dev = { dev: "http://127.0.0.1:4305" };
    const live = (path: string, origin = projectOrigin(id)) =>
      routeOf(new URL(`${origin}${path}`), dev, open);
    expect(live("/")).toEqual({ source: "http://127.0.0.1:4305/index.html" });
    expect(live("/", START_ORIGIN)).toEqual({ source: "http://127.0.0.1:4305/start.html" });
    expect(routeOf(new URL(SETTINGS_URL), dev, open)).toEqual({
      source: "http://127.0.0.1:4305/start.html?settings",
    });
    expect(live("/@vite/client")).toEqual({ source: "http://127.0.0.1:4305/@vite/client" });
    expect(live("/src/main.tsx?t=1")).toEqual({
      source: "http://127.0.0.1:4305/src/main.tsx?t=1",
    });
    expect(live("/api/me")).toMatchObject({ api: `${open.origin}/me` });
  });
});
