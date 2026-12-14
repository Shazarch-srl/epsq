/**
 * A language model's reply, read for the command bar: models write the plain Markdown of chat
 * (paragraphs, lists, bold, code), and name features by objectid. Pure, so what is shown as a
 * list or a link is tested without a browser. Nothing in a reply becomes HTML.
 */

/** A run of text in a block: plain, bold, code, or a feature the answer's tools named. */
export interface Span {
  readonly kind: "text" | "strong" | "code" | "feature";
  readonly text: string;
}

/** A paragraph, or a list of items, each a line of spans. */
export type ReplyBlock =
  | { readonly kind: "paragraph"; readonly spans: readonly Span[] }
  | { readonly kind: "list"; readonly ordered: boolean; readonly items: readonly Span[][] };

const ITEM = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/;
const HEADING = /^#{1,6}\s+(.*)$/;

/** The blocks of `reply`; the objectids in `features` become feature spans wherever they occur. */
export function readReply(reply: string, features: ReadonlySet<string>): ReplyBlock[] {
  const blocks: ReplyBlock[] = [];
  let lines: string[] = [];
  const closeParagraph = () => {
    if (lines.length > 0)
      blocks.push({ kind: "paragraph", spans: spansOf(lines.join(" "), features) });
    lines = [];
  };
  for (const raw of reply.split(/\r?\n/)) {
    const line = raw.trim();
    const item = ITEM.exec(raw);
    if (line === "") {
      closeParagraph();
    } else if (item !== null) {
      closeParagraph();
      const ordered = item[2] !== undefined;
      const spans = spansOf(item[3] ?? "", features);
      const last = blocks.at(-1);
      if (last?.kind === "list" && last.ordered === ordered) {
        blocks[blocks.length - 1] = { ...last, items: [...last.items, spans] };
      } else blocks.push({ kind: "list", ordered, items: [spans] });
    } else {
      // A heading reads as a bold line of its own.
      const heading = HEADING.exec(line);
      if (heading !== null) {
        closeParagraph();
        blocks.push({ kind: "paragraph", spans: [{ kind: "strong", text: heading[1] ?? "" }] });
      } else lines.push(line);
    }
  }
  closeParagraph();
  return blocks;
}

/** One line's spans: `**bold**` and `` `code` ``, then the features named in any of them. */
function spansOf(line: string, features: ReadonlySet<string>): Span[] {
  const marked: Span[] = line
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter((part) => part !== "")
    .map((part) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4
        ? { kind: "strong", text: part.slice(2, -2) }
        : part.startsWith("`") && part.endsWith("`") && part.length > 2
          ? { kind: "code", text: part.slice(1, -1) }
          : { kind: "text", text: part },
    );
  if (features.size === 0) return marked;
  // Longest first, so an objectid that contains another is linked whole.
  const ids = [...features].sort((a, b) => b.length - a.length).map(literal);
  const named = new RegExp(`(?<![\\w-])(${ids.join("|")})(?![\\w-])`);
  return marked.flatMap((span) =>
    span.text
      .split(named)
      .filter((part) => part !== "")
      .map(
        (part): Span =>
          features.has(part) ? { kind: "feature", text: part } : { ...span, text: part },
      ),
  );
}

/** `text` as a regular expression that matches it literally. */
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
