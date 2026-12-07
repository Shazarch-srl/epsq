/**
 * Code lists published as GML dictionaries (the SimpleDictionary profile of GML 3.1.1 that
 * CityGML code lists use, e.g. SIG3D's and AdV's): each `gml:Definition` is one code. Two
 * conventions exist: AdV gives the code as the `gml:name` with a `codeSpace` and the meaning
 * as another `gml:name`; SIG3D gives the code as the only `gml:name` and the meaning as the
 * `gml:description`. Parsed without an XML library: the profile is flat and fixed.
 */

export interface DictionaryEntry {
  readonly code: string;
  readonly definition?: string;
}

export type DictionaryParse =
  | { readonly ok: true; readonly entries: readonly DictionaryEntry[] }
  | { readonly ok: false; readonly problem: string };

const DEFINITION = /<(?:gml:)?Definition\b[^>]*>([\s\S]*?)<\/(?:gml:)?Definition>/g;
const NAME = /<(?:gml:)?name\b([^>]*)>([^<]*)<\/(?:gml:)?name>/g;
const DESCRIPTION = /<(?:gml:)?description\b[^>]*>([^<]*)<\/(?:gml:)?description>/;

/** The codes of a GML dictionary and what each means, in the dictionary's order. */
export function parseDictionary(xml: string): DictionaryParse {
  if (!/<(?:gml:)?Dictionary\b/.test(xml)) return { ok: false, problem: "Not a GML dictionary." };
  const entries: DictionaryEntry[] = [];
  for (const [, body = ""] of xml.matchAll(DEFINITION)) {
    const names = [...body.matchAll(NAME)].map(([, attributes = "", text = ""]) => ({
      coded: /\bcodeSpace\s*=/.test(attributes),
      text: decode(text.trim()),
    }));
    const description = decode(body.match(DESCRIPTION)?.[1]?.trim() ?? "");
    const coded = names.find((n) => n.coded);
    const code = coded?.text ?? names[0]?.text ?? "";
    const meaning =
      coded === undefined ? description : (names.find((n) => !n.coded)?.text ?? description);
    if (code === "") return { ok: false, problem: `Definition ${entries.length + 1} has no code.` };
    if (entries.some((e) => e.code === code))
      return { ok: false, problem: `Code ${code} repeats.` };
    entries.push(meaning === "" ? { code } : { code, definition: meaning });
  }
  return entries.length === 0
    ? { ok: false, problem: "The dictionary defines no code." }
    : { ok: true, entries };
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) =>
    name.startsWith("#x") || name.startsWith("#X")
      ? String.fromCodePoint(Number.parseInt(name.slice(2), 16))
      : name.startsWith("#")
        ? String.fromCodePoint(Number(name.slice(1)))
        : (ENTITIES[name] ?? whole),
  );
}
