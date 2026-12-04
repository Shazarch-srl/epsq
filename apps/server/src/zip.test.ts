import { describe, expect, it } from "vitest";
import { readZip } from "./zip.ts";
import { zip } from "./zip-writer.ts";

describe("readZip", () => {
  it("reads stored and deflated files", () => {
    const text = new TextEncoder().encode("hello ".repeat(100));
    const read = readZip(zip({ "a.txt": text, "b.txt": text }));
    if (!read.ok) throw new Error(read.problem);
    expect([...read.files.keys()]).toEqual(["a.txt", "b.txt"]);
    expect(read.files.get("b.txt")).toEqual(text);
  });

  it("refuses what is not a ZIP archive", () => {
    expect(readZip(new Uint8Array(100)).ok).toBe(false);
  });
});
