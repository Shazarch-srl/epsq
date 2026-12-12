import { describe, expect, it } from "vitest";
import { desktopText, guidePage } from "./guide-page.ts";

/** The page's body, without the frame every page has. */
const body = (markdown: string, links = {}) =>
  /<body>\n<h1>T<\/h1>\n([\s\S]*)\n<\/body>/.exec(guidePage(`# T\n\n${markdown}`, links))?.[1];

describe("desktopText", () => {
  it("leaves out what is for the stack and shows what is for the desktop", () => {
    const text = "a\n<!-- stack -->\nrun Docker\n<!-- /stack -->\n<!-- desktop\nopen it\n-->\nb";
    expect(desktopText(text)).toBe("a\n\nopen it\n\nb");
  });

  it("drops other comments", () => {
    expect(desktopText("a<!-- note -->b")).toBe("ab");
  });

  it("refuses a mark without its counterpart", () => {
    expect(() => desktopText("<!-- stack -->\nrun Docker")).toThrow("has no counterpart");
    expect(() => desktopText("run Docker\n<!-- /stack -->")).toThrow("has no counterpart");
  });
});

describe("guidePage", () => {
  it("names the page after the document's title and escapes it", () => {
    expect(guidePage("# A & B", {})).toContain("<title>A &amp; B</title>");
    expect(() => guidePage("No title", {})).toThrow("no title");
  });

  it("joins a paragraph's lines, with code, emphasis and web addresses", () => {
    expect(body("Type `a < _b_`\nand **press** _Enter_ at <http://localhost:1>.")).toBe(
      '<p>Type <code>a &lt; _b_</code>\nand <strong>press</strong> <em>Enter</em> at <a href="http://localhost:1">http://localhost:1</a>.</p>',
    );
  });

  it("leaves underscores inside a word alone", () => {
    expect(body("The code 31001_3015 and 1_2.")).toBe("<p>The code 31001_3015 and 1_2.</p>");
  });

  it("keeps an item's paragraphs and lists inside it, so the numbers go on", () => {
    expect(body("1. One:\n   - inner\n\n   more\n\n2. Two\n   lines")).toBe(
      "<ol>\n<li><p>One:</p>\n<ul>\n<li><p>inner</p></li>\n</ul>\n<p>more</p></li>\n<li><p>Two\nlines</p></li>\n</ol>",
    );
  });

  it("makes tables and code blocks", () => {
    expect(body("| a | b |\n| - | - |\n| 1 | `2` |")).toBe(
      "<table>\n<tr><th>a</th><th>b</th></tr>\n<tr><td>1</td><td><code>2</code></td></tr>\n</table>",
    );
    expect(body("```bash\na && b\n```")).toBe("<pre><code>a &amp;&amp; b</code></pre>");
  });

  it("leads relative links to the guide's pages, and offers its files for saving", () => {
    const links = { "x/README.md": "survey.html", "x/a.jpg": "a.jpg" };
    expect(body("[sheet](x/README.md) and [`a`](x/a.jpg)", links)).toBe(
      '<p><a href="survey.html" target="_blank">sheet</a> and <a href="a.jpg" download><code>a</code></a></p>',
    );
  });

  it("refuses a link the guide has nothing for, and Markdown it does not read", () => {
    expect(() => body("[sheet](gone.md)")).toThrow("nothing for the link to gone.md");
    expect(() => body("> quoted")).toThrow("not one a guide uses");
    expect(() => body("```\nno end")).toThrow("no end");
  });
});
