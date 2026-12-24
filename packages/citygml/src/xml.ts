/** An XML document as a tree of elements, their names resolved to namespaces. */
import sax from "sax";

export interface XmlElement {
  /** Namespace URI; empty when the element is in none. */
  readonly uri: string;
  readonly name: string;
  /** By `name`, or `{uri}name` for an attribute in a namespace. */
  readonly attributes: ReadonlyMap<string, string>;
  readonly children: readonly XmlElement[];
  /** The text directly inside, trimmed. */
  readonly text: string;
}

export const GML = "http://www.opengis.net/gml/3.2";
const XLINK = "http://www.w3.org/1999/xlink";

/** An element's `gml:id`. */
export const gmlId = (element: XmlElement) => element.attributes.get(`{${GML}}id`);
/** What an element points to with `xlink:href`. */
export const href = (element: XmlElement) => element.attributes.get(`{${XLINK}}href`);
/** The `gml:id` an `xlink:href` names in the same file (`#id`); undefined for any other. */
export const localHref = (element: XmlElement) => /^#(.+)$/.exec(href(element) ?? "")?.[1];

/** The root element of an XML file, or why it is not one. */
export function parseXml(
  bytes: Uint8Array,
): { readonly ok: true; readonly root: XmlElement } | { readonly ok: false; readonly why: string } {
  const text = decode(bytes);
  if (text === undefined) return { ok: false, why: "Its text encoding is not one EPSq reads." };
  const parser = sax.parser(true, { xmlns: true });
  type Open = { uri: string; name: string; attributes: Map<string, string>; text: string };
  const open: (Open & { children: XmlElement[] })[] = [];
  let root: XmlElement | undefined;
  parser.onopentag = (tag) => {
    const attributes = new Map(
      Object.values(tag.attributes).map((a) => [
        a.uri === "" ? a.local : `{${a.uri}}${a.local}`,
        a.value,
      ]),
    );
    open.push({ uri: tag.uri, name: tag.local, attributes, children: [], text: "" });
  };
  const addText = (piece: string) => {
    const current = open.at(-1);
    if (current !== undefined) current.text += piece;
  };
  parser.ontext = addText;
  parser.oncdata = addText;
  parser.onclosetag = () => {
    const closed = open.pop();
    if (closed === undefined) return;
    const element = { ...closed, text: closed.text.trim() };
    const parent = open.at(-1);
    if (parent === undefined) root = element;
    else parent.children.push(element);
  };
  parser.onerror = (error) => {
    throw error;
  };
  try {
    parser.write(text).close();
  } catch (error) {
    // sax puts the position on lines of its own below the message.
    const [message = ""] = (error as Error).message.split("\n");
    return { ok: false, why: `It is not well-formed XML: line ${parser.line + 1}, ${message}` };
  }
  return root === undefined ? { ok: false, why: "It has no XML element." } : { ok: true, root };
}

/** The file's text, in the encoding its byte order mark or its XML declaration names. */
function decode(bytes: Uint8Array): string | undefined {
  const marked =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? "utf-16be"
        : undefined;
  const declaration = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const declared = /^\W*<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)["']/.exec(declaration)?.[1];
  try {
    return new TextDecoder(marked ?? declared ?? "utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}
