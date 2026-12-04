/**
 * History as the CityGML 3.0 Versioning module (OGC 20-010, Versioning module; GML encoding
 * OGC 21-006r2): every committed change set is a `vers:Version` holding the top-level feature
 * versions current after it, reached from the previous one by a `vers:VersionTransition` whose
 * transactions come from the ledger (ADR-0015). Imported data is the first Version.
 *
 * citydb-tool writes every version of a feature with the same `gml:id`, so versions get ids of
 * their own: the current version keeps its objectid, a terminated one becomes `objectid_tN`
 * (N its rank in creation order), and so do the ids of its parts; `gml:identifier` stays the
 * objectid, shared by all versions.
 */

/** One row of a top-level feature: one version of it. */
export interface FeatureVersionRow {
  readonly id: number;
  readonly objectid: string;
  readonly creationDate: string;
  readonly terminationDate?: string;
}

/** What Versioning needs of one committed change set. */
export interface VersioningCommit {
  readonly id: string;
  readonly intent: string;
  readonly committedAt: string;
  /** Rows replaced (`previous`) and written (`next`); rows of parts are ignored. */
  readonly changes: readonly { readonly previous?: number; readonly next?: number }[];
}

export const VERSIONING_NAMESPACE = "http://www.opengis.net/citygml/versioning/3.0";
const VERSIONING_SCHEMA = "https://schemas.opengis.net/citygml/versioning/3.0/versioning.xsd";
/** Code space of the shared `gml:identifier`: the 3DCityDB objectid. */
export const OBJECTID_CODE_SPACE = "urn:gromatica:objectid";

const time = (iso: string) => Date.parse(iso);

/** The suffix each row's ids take: "" for the current version, `_tN` for terminated ones. */
export function versionSuffixes(rows: readonly FeatureVersionRow[]): Map<number, string> {
  const byObject = new Map<string, FeatureVersionRow[]>();
  for (const row of rows) byObject.set(row.objectid, [...(byObject.get(row.objectid) ?? []), row]);
  const suffixes = new Map<number, string>();
  for (const versions of byObject.values()) {
    versions.sort((a, b) => time(a.creationDate) - time(b.creationDate) || a.id - b.id);
    versions.forEach((row, i) => {
      suffixes.set(row.id, row.terminationDate === undefined ? "" : `_t${i + 1}`);
    });
  }
  return suffixes;
}

/** Rewrites a citydb-tool CityGML 3.0 export of all versions (`--validity=all`) as Versioning. */
export function toVersioning(
  xml: string,
  rows: readonly FeatureVersionRow[],
  commits: readonly VersioningCommit[],
): string {
  const suffixes = versionSuffixes(rows);
  const gmlId = (row: FeatureVersionRow) => `${row.objectid}${suffixes.get(row.id) ?? ""}`;
  const key = (objectid: string, created: string, ended: string | undefined) =>
    `${objectid} ${time(created)} ${ended === undefined ? "" : time(ended)}`;
  const byVersion = new Map(
    rows.map((r) => [key(r.objectid, r.creationDate, r.terminationDate), r]),
  );
  /** Ids a block renamed, by their name in the export. */
  const renamed = new Map<string, string>();

  const rewritten = xml.replace(MEMBER, (block: string) => {
    const top = /\bgml:id="([^"]*)"/.exec(block);
    const life =
      /<(?:\w+:)?creationDate>([^<]*)<\/(?:\w+:)?creationDate>\s*(?:<(?:\w+:)?terminationDate>([^<]*)<)?/.exec(
        block,
      );
    if (top?.[1] === undefined || life?.[1] === undefined) return block;
    const row = byVersion.get(key(fromXml(top[1]), life[1], life[2]));
    if (row === undefined) return block;
    return withIdentifier(withSuffix(block, suffixes.get(row.id) ?? "", renamed), row.objectid);
  });

  // citydb-tool writes a part once, in the first version that has it, and later versions
  // reference it there: such references follow the part to its new id.
  const present = new Set([...rewritten.matchAll(/\bgml:id="([^"]*)"/g)].map((m) => m[1]));
  const resolved = rewritten.replace(REFERENCE, (whole, lead: string, id: string) => {
    const target = renamed.get(id);
    return present.has(id) || target === undefined ? whole : `${lead}#${target}`;
  });
  return withMembers(resolved, (core) =>
    versioningMembers(rows, commits, core, (row) => {
      const id = gmlId(row);
      return present.has(toXml(id)) ? id : undefined;
    }),
  );
}

const MEMBER = /<((?:\w+:)?cityObjectMember)\b[^>]*>[\s\S]*?<\/\1>/g;
/** A local reference, `#id`, as an attribute value (xlink:href, uri) or as text. */
const REFERENCE = /(="|>)#([^"<]*)(?=["<])/g;

/** Suffixes every id the block defines, and the block's references to them. */
function withSuffix(block: string, suffix: string, renamed: Map<string, string>): string {
  if (suffix === "") return block;
  const defined = new Set([...block.matchAll(/\bgml:id="([^"]*)"/g)].map((m) => m[1]));
  return block
    .replace(/\bgml:id="([^"]*)"/g, (_, id: string) => {
      if (!renamed.has(id)) renamed.set(id, `${id}${suffix}`);
      return `gml:id="${id}${suffix}"`;
    })
    .replace(REFERENCE, (whole, lead: string, id: string) =>
      defined.has(id) ? `${lead}#${id}${suffix}` : whole,
    );
}

/** Adds `gml:identifier` to the block's feature where GML puts it: after the description. */
function withIdentifier(block: string, objectid: string): string {
  const feature = /<[^>]*\bgml:id="[^"]*"[^>]*>/.exec(block);
  if (feature === null) return block;
  const start = feature.index + feature[0].length;
  const description =
    /^\s*(?:<gml:description\b[^>]*?(?:\/>|>[\s\S]*?<\/gml:description>))?\s*(?:<gml:descriptionReference\b[^>]*\/>)?/.exec(
      block.slice(start),
    )?.[0] ?? "";
  const at = start + description.trimEnd().length;
  if (/^\s*<gml:identifier\b/.test(block.slice(at))) return block;
  const indent = /^\s*/.exec(block.slice(start))?.[0] ?? "";
  const identifier = `<gml:identifier codeSpace="${OBJECTID_CODE_SPACE}">${toXml(objectid)}</gml:identifier>`;
  return block.slice(0, at) + indent + identifier + block.slice(at);
}

/** The rows valid just after `t`, or just before it. */
const validAt = (rows: readonly FeatureVersionRow[], t: number, after: boolean) =>
  rows.filter((r) => {
    const created = time(r.creationDate);
    const ended = r.terminationDate === undefined ? Infinity : time(r.terminationDate);
    return after ? created <= t && ended > t : created < t && ended >= t;
  });

/**
 * The Versions and VersionTransitions, as members of a CityModel whose core prefix is `core`;
 * `exported` gives the id of a row in the document, undefined when the export left it out.
 */
function versioningMembers(
  rows: readonly FeatureVersionRow[],
  commits: readonly VersioningCommit[],
  core: string,
  exported: (row: FeatureVersionRow) => string | undefined,
): string[] {
  const byRow = new Map(rows.map((r) => [r.id, r]));
  const ordered = [...commits].sort((a, b) => time(a.committedAt) - time(b.committedAt));
  const first = ordered[0];
  const initial =
    first === undefined
      ? rows.filter((r) => r.terminationDate === undefined)
      : validAt(rows, time(first.committedAt), false);

  const version = (id: string, members: readonly FeatureVersionRow[], created?: string) => {
    const refs = members.flatMap((row) => exported(row) ?? []).sort();
    return (
      `<${core}versionMember>\n    <vers:Version gml:id="${id}">` +
      (created === undefined
        ? ""
        : `\n      <${core}creationDate>${created}</${core}creationDate>`) +
      refs.map((ref) => `\n      <vers:versionMember xlink:href="#${toXml(ref)}"/>`).join("") +
      `\n    </vers:Version>\n  </${core}versionMember>`
    );
  };
  const reference = (name: string, row: FeatureVersionRow | undefined) => {
    const id = row && exported(row);
    return id === undefined ? "" : `\n          <vers:${name} xlink:href="#${toXml(id)}"/>`;
  };

  const members = [version("version-initial", initial)];
  let previous = "version-initial";
  for (const commit of ordered) {
    const id = `version-${commit.id}`;
    members.push(version(id, validAt(rows, time(commit.committedAt), true), commit.committedAt));
    const transactions = commit.changes.flatMap((change) => {
      const old = change.previous === undefined ? undefined : byRow.get(change.previous);
      const next = change.next === undefined ? undefined : byRow.get(change.next);
      // Rows of parts are not in `rows`: they change with their feature.
      if (old === undefined && next === undefined) return [];
      const type = old === undefined ? "insert" : next === undefined ? "delete" : "replace";
      return [
        "\n      <vers:transaction>\n        <vers:Transaction>" +
          `\n          <vers:type>${type}</vers:type>` +
          reference("oldFeature", old) +
          reference("newFeature", next) +
          "\n        </vers:Transaction>\n      </vers:transaction>",
      ];
    });
    members.push(
      `<${core}versionTransitionMember>\n    <vers:VersionTransition gml:id="transition-${commit.id}">` +
        `\n      <vers:reason>${toXml(commit.intent)}</vers:reason>` +
        "\n      <vers:clonePredecessor>false</vers:clonePredecessor>" +
        "\n      <vers:type>historicalSuccession</vers:type>" +
        `\n      <vers:from xlink:href="#${previous}"/>\n      <vers:to xlink:href="#${id}"/>` +
        transactions.join("") +
        `\n    </vers:VersionTransition>\n  </${core}versionTransitionMember>`,
    );
    previous = id;
  }
  return members;
}

/** Appends the members to the CityModel and declares the Versioning namespace and schema. */
function withMembers(xml: string, members: (core: string) => readonly string[]): string {
  const root = /<((\w+:)?CityModel)\b([^>]*)>/.exec(xml);
  const end = root === null ? -1 : xml.lastIndexOf(`</${root[1]}>`);
  if (root === null || end < 0) return xml;
  let attributes = root[3] ?? "";
  if (!attributes.includes(`"${VERSIONING_NAMESPACE}"`)) {
    attributes = attributes.replace(
      /\bxsi:schemaLocation="([^"]*)"/,
      (_, pairs: string) =>
        `xsi:schemaLocation="${pairs} ${VERSIONING_NAMESPACE} ${VERSIONING_SCHEMA}"`,
    );
    attributes += ` xmlns:vers="${VERSIONING_NAMESPACE}"`;
  }
  return (
    xml.slice(0, root.index) +
    `<${root[1]}${attributes}>` +
    xml.slice(root.index + root[0].length, end) +
    members(root[2] ?? "")
      .map((m) => `  ${m}\n`)
      .join("") +
    xml.slice(end)
  );
}

const toXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fromXml = (text: string) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
