import { describe, expect, it } from "vitest";
import { readReply } from "./reply-text.ts";

const none = new Set<string>();

describe("readReply", () => {
  it("reads paragraphs apart and joins the lines of one", () => {
    expect(readReply("One line\nthe same paragraph.\n\nAnother.", none)).toEqual([
      { kind: "paragraph", spans: [{ kind: "text", text: "One line the same paragraph." }] },
      { kind: "paragraph", spans: [{ kind: "text", text: "Another." }] },
    ]);
  });

  it("reads bulleted and numbered lists, each its own list", () => {
    const blocks = readReply("Found:\n- first\n* second\n1. one\n2) two", none);
    expect(blocks.map((b) => b.kind)).toEqual(["paragraph", "list", "list"]);
    expect(blocks[1]).toEqual({
      kind: "list",
      ordered: false,
      items: [[{ kind: "text", text: "first" }], [{ kind: "text", text: "second" }]],
    });
    expect(blocks[2]).toMatchObject({ kind: "list", ordered: true });
  });

  it("reads bold, code and headings, and leaves other marks as written", () => {
    expect(readReply("## Roofs\n**Flat**: `1000`, <b>not html</b>", none)).toEqual([
      { kind: "paragraph", spans: [{ kind: "strong", text: "Roofs" }] },
      {
        kind: "paragraph",
        spans: [
          { kind: "strong", text: "Flat" },
          { kind: "text", text: ": " },
          { kind: "code", text: "1000" },
          { kind: "text", text: ", <b>not html</b>" },
        ],
      },
    ]);
  });

  it("links the features the tools named, whole and in code too", () => {
    const features = new Set(["DEBE1", "DEBE12"]);
    expect(readReply("DEBE12 and `DEBE1`, not DEBE123.", features)).toEqual([
      {
        kind: "paragraph",
        spans: [
          { kind: "feature", text: "DEBE12" },
          { kind: "text", text: " and " },
          { kind: "feature", text: "DEBE1" },
          { kind: "text", text: ", not DEBE123." },
        ],
      },
    ]);
  });
});
