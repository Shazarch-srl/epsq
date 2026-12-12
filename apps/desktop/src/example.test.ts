import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { createExample, exampleEnv, exampleName, readCodeLists } from "./example.ts";
import { localProject, parseProjects } from "./projects.ts";

// Reached only when the app runs; loading it in a fresh checkout would install Electron.
vi.mock("electron", () => ({ utilityProcess: {} }));

const XML = `<gml:Dictionary xmlns:gml="http://www.opengis.net/gml"><gml:name>Roofs</gml:name>
<gml:dictionaryEntry><gml:Definition><gml:description>Flachdach</gml:description>
<gml:name>1000</gml:name></gml:Definition></gml:dictionaryEntry></gml:Dictionary>`;
const bytes = new TextEncoder().encode(XML);
const published = {
  url: "https://example.org/roofs.xml",
  type: "bldg:RoofTypeValue",
  sha256: createHash("sha256").update(bytes).digest("hex"),
};

const plain = localProject("0f8e2c1a-7b6d-4c3e-9a10-5e4f3d2c1b0a", {
  name: "Berlin Mitte example",
  srid: 25833,
  person: "Ada Lovelace",
});

describe("createExample", () => {
  const deps = {
    store: {
      localServer: async () => ({ ok: true as const, value: undefined }),
    } as unknown as Parameters<typeof createExample>[0]["store"],
    opener: { open: async () => ({ ok: true as const }), current: () => undefined },
    scripts: "/nowhere",
    download: async () => {
      throw new Error("nothing is downloaded before the local server is ready");
    },
  };

  it("says why it cannot make one: no example, no name, or no local server yet", async () => {
    const person = "Ada Lovelace";
    const example = "/app/example";
    expect(await createExample(deps, { person })).toMatchObject({
      ok: false,
      error: expect.stringContaining("does not include the example"),
    });
    expect(await createExample({ ...deps, example }, { person: " " })).toMatchObject({
      ok: false,
      error: "Give the name approvals record.",
    });
    expect(await createExample({ ...deps, example }, { person })).toMatchObject({
      ok: false,
      error: "Set up the local server first.",
    });
  });
});

describe("readCodeLists", () => {
  it("reads the published lists' codes", async () => {
    const lists = await readCodeLists([published], async () => bytes);
    expect(lists).toMatchObject({
      ok: true,
      value: [{ url: published.url, type: published.type, entries: [{ code: "1000" }] }],
    });
  });

  it("gives none when one cannot be reached", async () => {
    const lists = await readCodeLists([published, { ...published, url: "gone" }], async (url) => {
      if (url === "gone") throw new Error("offline");
      return bytes;
    });
    expect(lists).toEqual({ ok: false, error: "gone: offline" });
  });

  it("refuses a file other than the one the example was written against", async () => {
    const lists = await readCodeLists([{ ...published, sha256: "0" }], async () => bytes);
    expect(lists).toMatchObject({ ok: false, error: expect.stringContaining("is not the file") });
  });
});

describe("exampleName", () => {
  it("numbers an example made beside earlier ones", () => {
    expect(exampleName(["Mitte survey"])).toBe("Berlin Mitte example");
    expect(exampleName(["Berlin Mitte example", "Berlin Mitte example 2"])).toBe(
      "Berlin Mitte example 3",
    );
  });
});

describe("exampleEnv", () => {
  it("gives the example's server its case, and its profile with the code lists it names", () => {
    expect(exampleEnv({ ...plain, example: { codeLists: true } }, "/app/example")).toEqual({
      EPSQ_CASE: "/app/example",
      EPSQ_PROFILE: "/app/example/profile.json",
    });
    expect(exampleEnv({ ...plain, example: { codeLists: false } }, "/app/example")).toEqual({
      EPSQ_CASE: "/app/example",
    });
  });

  it("gives other projects nothing, nor the example where this build ships none", () => {
    expect(exampleEnv(plain, "/app/example")).toEqual({});
    expect(exampleEnv({ ...plain, example: { codeLists: true } }, undefined)).toEqual({});
  });
});

describe("the saved example", () => {
  it("is read back, and refused when it does not say whether it has its code lists", () => {
    const saved = [{ ...plain, example: { codeLists: false } }];
    expect(parseProjects(JSON.stringify(saved))).toEqual({ ok: true, value: saved });
    expect(parseProjects(JSON.stringify([{ ...plain, example: {} }])).ok).toBe(false);
  });
});

describe("the case's files", () => {
  it("name the same tile and code lists for the stack and for the example", async () => {
    const read = (name: string) =>
      readFile(new URL(`../../../cases/berlin-mitte/${name}`, import.meta.url), "utf8");
    const [load, build, lists] = await Promise.all(
      ["load.sh", "build-example.sh", "code-lists.json"].map(read),
    );
    const tile = /^sum=(\w{64})$/m.exec(build ?? "")?.[1];
    expect(tile).toBeDefined();
    const published = JSON.parse(lists ?? "[]") as { url: string; sha256: string }[];
    expect(published).toHaveLength(2);
    const files = published.map((l) => l.url.slice(l.url.lastIndexOf("/") + 1));
    for (const part of [tile, ...files, ...published.map((l) => l.sha256)]) {
      expect(load).toContain(part);
    }
  });
});
