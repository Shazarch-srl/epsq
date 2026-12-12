/**
 * The example's guide as web pages (ADR-0033): the case's own documents, written in Markdown,
 * made into what EPSq Desktop opens. Reads only the Markdown they use, and throws on anything
 * else rather than show it wrong, so the build stops where a document needs more.
 */

/**
 * The document as EPSq Desktop's guide says it: without what is between `<!-- stack -->` and
 * `<!-- /stack -->`, and with what its `<!-- desktop … -->` comments hold.
 */
export function desktopText(markdown: string): string {
  const text = markdown
    .replace(/<!-- stack -->[\s\S]*?<!-- \/stack -->/g, "")
    .replace(/<!-- desktop\n([\s\S]*?)-->/g, "$1");
  const left = /<!-- \/?(?:stack|desktop)\b/.exec(text);
  if (left !== null) throw new Error(`"${left[0]}" has no counterpart`);
  return text.replace(/<!--[\s\S]*?-->/g, "");
}

/**
 * A whole page of `markdown`. `links` says where the page's relative links lead in the guide;
 * one it does not name is a programmer error. What is not a page there is offered for saving.
 */
export function guidePage(markdown: string, links: Readonly<Record<string, string>>): string {
  const title = /^# (.+)$/m.exec(markdown)?.[1];
  if (title === undefined) throw new Error("The document has no title");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escaped(title)}</title>
<style>
:root { color-scheme: light dark; font: 16px/1.6 system-ui, sans-serif; }
body { max-width: 44rem; margin: 0 auto; padding: 2rem 1.5rem 4rem; }
h1, h2, h3 { line-height: 1.25; }
h2 { margin-top: 2.5rem; }
li { margin: 0.5rem 0; }
code { font-size: 0.9em; overflow-wrap: anywhere; }
pre { overflow-x: auto; padding: 0.75rem 1rem; border: 1px solid GrayText; }
table { border-collapse: collapse; }
th, td { padding: 0.35rem 0.6rem; border: 1px solid GrayText; text-align: left; vertical-align: top; }
</style>
</head>
<body>
${blocks(markdown.split("\n"), links)}
</body>
</html>
`;
}

type Links = Readonly<Record<string, string>>;

const FENCE = /^```\w*$/;
const HEADING = /^(#{1,3}) (.+)$/;
const ITEM = /^(-|\d+\.)( +)/;
/** What ends a paragraph besides a blank line. */
const starts = (line: string) =>
  FENCE.test(line) || HEADING.test(line) || ITEM.test(line) || line.startsWith("|");

/** The blocks of `lines`, in order. */
function blocks(lines: readonly string[], links: Links): string {
  const out: string[] = [];
  let at = 0;
  /** The lines from here as long as they satisfy `go`, which it passes. */
  const take = (go: (line: string) => boolean) => {
    const from = at;
    while (at < lines.length && go(lines[at] ?? "")) at++;
    return lines.slice(from, at);
  };
  while (at < lines.length) {
    const line = lines[at] ?? "";
    const heading = HEADING.exec(line);
    if (line.trim() === "") at++;
    else if (heading !== null) {
      const level = heading[1]?.length;
      out.push(`<h${level}>${inline(heading[2] ?? "", links)}</h${level}>`);
      at++;
    } else if (FENCE.test(line)) {
      at++;
      const code = take((l) => l !== "```");
      if (at === lines.length) throw new Error("A code block has no end");
      at++;
      out.push(`<pre><code>${escaped(code.join("\n"))}</code></pre>`);
    } else if (line.startsWith("|")) {
      out.push(
        table(
          take((l) => l.startsWith("|")),
          links,
        ),
      );
    } else if (ITEM.test(line)) {
      const ordered = /^\d/.test(line);
      const own = (l: string) => ITEM.test(l) && /^\d/.test(l) === ordered;
      out.push(
        list(
          take((l) => own(l) || l.trim() === "" || l.startsWith("  ")),
          links,
        ),
      );
    } else {
      if (/^[>#<*+=]|^ /.test(line) && !line.startsWith("**")) {
        throw new Error(`This Markdown is not one a guide uses: ${line}`);
      }
      at++;
      const rest = take((l) => l.trim() !== "" && !starts(l));
      out.push(`<p>${inline([line, ...rest].join("\n"), links)}</p>`);
    }
  }
  return out.join("\n");
}

/** A list of one kind; an item's indented lines are blocks of its own. */
function list(lines: readonly string[], links: Links): string {
  const items: string[][] = [];
  let indent = 0;
  for (const line of lines) {
    const marker = ITEM.exec(line)?.[0];
    if (marker !== undefined) {
      indent = marker.length;
      items.push([line.slice(indent)]);
    } else items.at(-1)?.push(line.slice(indent));
  }
  const html = items.map((item) => `<li>${blocks(item, links)}</li>`).join("\n");
  return /^\d/.test(lines[0] ?? "") ? `<ol>\n${html}\n</ol>` : `<ul>\n${html}\n</ul>`;
}

/** A table: its header, the line under it, and its rows. */
function table([header = "", , ...rows]: readonly string[], links: Links): string {
  const row = (line: string, tag: string) => {
    const cells = line.split("|").slice(1, -1);
    return `<tr>${cells.map((c) => `<${tag}>${inline(c.trim(), links)}</${tag}>`).join("")}</tr>`;
  };
  return `<table>\n${[row(header, "th"), ...rows.map((r) => row(r, "td"))].join("\n")}\n</table>`;
}

/** Text with its code, links and emphasis. */
function inline(text: string, links: Links): string {
  // Code first, kept aside between characters no document uses: nothing in it is markup.
  const code: string[] = [];
  const kept = text.replace(/`([^`]+)`/g, (_, c: string) => `\uE000${code.push(c) - 1}\uE000`);
  return escaped(kept)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, to: string) => link(label, to, links))
    .replace(/&lt;(https?:[^\s]+?)&gt;/g, '<a href="$1">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])_([^_]+)_(?=[\s.,;:)]|$)/g, "$1<em>$2</em>")
    .replace(
      /\uE000(\d+)\uE000/g,
      (_, n: string) => `<code>${escaped(code[Number(n)] ?? "")}</code>`,
    );
}

/** A link: to the web as it is, to a page of the guide to keep open beside it, or to a file to save. */
function link(label: string, to: string, links: Links): string {
  if (/^https?:/.test(to)) return `<a href="${to}">${label}</a>`;
  const target = links[to];
  if (target === undefined) throw new Error(`The guide has nothing for the link to ${to}`);
  const opens = target.endsWith(".html") ? ' target="_blank"' : " download";
  return `<a href="${target}"${opens}>${label}</a>`;
}

const escaped = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
