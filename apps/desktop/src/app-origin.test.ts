import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { routeOf } from "./app-origin.ts";

const web = join("/", "epsq", "web");
const server = "http://127.0.0.1:52171";
const route = (path: string) => routeOf(new URL(`epsq://app${path}`), server, web);

describe("routeOf", () => {
  it("forwards the API to the server without its prefix, with the query", () => {
    expect(route("/api/features?limit=5")).toEqual({ api: `${server}/features?limit=5` });
    expect(route("/api")).toEqual({ api: `${server}/` });
  });

  it("serves the editor's files from its build", () => {
    expect(route("/assets/index-1a2b.js")).toEqual({
      file: join(web, "assets", "index-1a2b.js"),
    });
  });

  it("serves the editor's page for the root and for paths without an extension", () => {
    expect(route("/")).toEqual({ file: join(web, "index.html") });
    expect(route("/features/42")).toEqual({ file: join(web, "index.html") });
  });

  it("does not take a path for the API that only starts like it", () => {
    expect(route("/apiary.png")).toEqual({ file: join(web, "apiary.png") });
  });

  it("refuses a path that climbs out of the build", () => {
    expect(route("/..%2F..%2Fetc%2Fpasswd.txt")).toEqual({ refused: "/../../etc/passwd.txt" });
  });
});
