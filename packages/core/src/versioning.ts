/**
 * History as the CityGML 3.0 Versioning module (OGC 20-010, Versioning module; GML encoding
 * OGC 21-006r2): every committed change set is a `vers:Version` holding the top-level feature
 * versions current after it, reached from the previous one by a `vers:VersionTransition` whose
 * transactions come from the ledger (ADR-0015). Imported data is the first Version.
 *
 * The document is joined from one citydb-tool export per Version, so each version carries its
 * own parts (ADR-0023). Versions get ids of their own: the current version keeps its objectid,
 * a terminated one becomes `objectid_tN` (N its rank in creation order), and so do the ids of
 * its parts; `gml:identifier` keeps the objectid of every renamed feature.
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
export const OBJECTID_CODE_SPACE = "urn:epsq:objectid";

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

/**
 * One citydb-tool CityGML 3.0 export: the top-level feature versions valid at `at` (now when
 * undefined) and created after `createdAfter`, each written with its own parts (ADR-0023).
 */
export interface VersionExport {
  readonly at?: string;
  readonly createdAfter?: string;
}

/**
 * The exports a Versioning document is made of, oldest first: the imported data just before
 * the first commit, what each commit created, and what was created since the last one.
 */
export function versionExports(commits: readonly VersioningCommit[]): VersionExport[] {
  const times = commits.map((c) => time(c.committedAt)).sort((a, b) => a - b);
  const first = times[0];
  if (first === undefined) return [{}];
  const iso = (t: number) => new Date(t).toISOString();
  const before = first - 1;
  return [
    { at: iso(before) },
    ...times.map((t, i) => ({ at: iso(t), createdAfter: iso(times[i - 1] ?? before) })),
    { createdAfter: iso(times[times.length - 1] ?? before) },
  ];
}

/** A block as written, with the ids it defines and when its version was exported. */
interface Written {
  readonly block: string;
  readonly at: number;
  readonly defined: ReadonlySet<string>;
}

/**
 * Joins citydb-tool's exports, made as `versionExports` says and given in its order, into one
 * CityGML 3.0 Versioning document (ADR-0015, ADR-0023).
 */
export function toVersioning(
  exports: readonly { readonly at?: string; readonly xml: string }[],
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
  /** Where each id the exports define was written: under its new id, by a version valid then. */
  const copies = new Map<string, { id: string; from: number; to: number }[]>();

  const written: Written[] = exports.flatMap(({ at, xml }) =>
    (xml.match(MEMBER) ?? []).map((block) => {
      const defined = new Set([...block.matchAll(/\bgml:id="([^"]*)"/g)].map((m) => m[1] ?? ""));
      const top = /\bgml:id="([^"]*)"/.exec(block);
      const life =
        /<(?:\w+:)?creationDate>([^<]*)<\/(?:\w+:)?creationDate>\s*(?:<(?:\w+:)?terminationDate>([^<]*)<)?/.exec(
          block,
        );
      const row =
        top?.[1] === undefined || life?.[1] === undefined
          ? undefined
          : byVersion.get(key(fromXml(top[1]), life[1], life[2]));
      const suffix = row === undefined ? "" : (suffixes.get(row.id) ?? "");
      for (const id of defined) {
        copies.set(id, [
          ...(copies.get(id) ?? []),
          {
            id: `${id}${suffix}`,
            from: row === undefined ? -Infinity : time(row.creationDate),
            to: row?.terminationDate === undefined ? Infinity : time(row.terminationDate),
          },
        ]);
      }
      const renamed = withSuffix(block, suffix, defined);
      return {
        block: row === undefined ? renamed : withIdentifier(renamed, row.objectid),
        at: at === undefined ? Infinity : time(at),
        defined,
      };
    }),
  );

  // A reference to another feature, or to its part, goes to the version valid at the export.
  const blocks = written.map(({ block, at, defined }) =>
    block.replace(REFERENCE, (whole, lead: string, id: string) => {
      if (defined.has(id)) return whole;
      const found = copies.get(id);
      const copy = found?.find((c) => c.from <= at && at < c.to) ?? found?.[0];
      return copy === undefined ? whole : `${lead}#${copy.id}`;
    }),
  );
  const present = new Set(
    blocks.flatMap((b) => [...b.matchAll(/\bgml:id="([^"]*)"/g)].map((m) => m[1])),
  );
  return assembled(exports[0]?.xml ?? "", blocks, (core) =>
    versioningMembers(rows, commits, core, (row) => {
      const id = gmlId(row);
      return present.has(toXml(id)) ? id : undefined;
    }),
  );
}

const MEMBER = /<((?:\w+:)?cityObjectMember)\b[^>]*>[\s\S]*?<\/\1>/g;
/** A local reference, `#id`, as an attribute value (xlink:href, uri) or as text. */
const REFERENCE = /(="|>)#([^"<]*)(?=["<])/g;

/**
 * Suffixes every id the block defines and its references to them. Each feature renamed, parts
 * included, keeps its id as `gml:identifier`, so a read back still knows it (ADR-0023).
 */
function withSuffix(block: string, suffix: string, defined: ReadonlySet<string>): string {
  if (suffix === "") return block;
  const renamed = block
    .replace(/\bgml:id="([^"]*)"/g, (_, id: string) => `gml:id="${id}${suffix}"`)
    .replace(REFERENCE, (whole, lead: string, id: string) =>
      defined.has(id) ? `${lead}#${id}${suffix}` : whole,
    );
  // Every element with an id that is not GML's own (a geometry) is a feature or an object
  // GML lets carry an identifier; from the last, so earlier offsets hold.
  const tags = [...renamed.matchAll(/<(?!gml:)[\w.:-]+\b[^>]*?\bgml:id="([^"]*)"[^>]*>/g)];
  return tags.reduceRight((out, tag) => {
    const end = (tag.index ?? 0) + tag[0].length;
    const id = (tag[1] ?? "").slice(0, -suffix.length);
    return out.slice(0, end) + identifierAfter(out.slice(end), id);
  }, renamed);
}

/** Adds `gml:identifier` to the block's feature where GML puts it: after the description. */
function withIdentifier(block: string, objectid: string): string {
  const feature = /<[^>]*\bgml:id="[^"]*"[^>]*>/.exec(block);
  if (feature === null) return block;
  const start = feature.index + feature[0].length;
  return block.slice(0, start) + identifierAfter(block.slice(start), toXml(objectid));
}

/** `rest` starts after an element's start tag; puts the identifier after its description. */
function identifierAfter(rest: string, objectid: string): string {
  const description =
    /^\s*(?:<gml:description\b[^>]*?(?:\/>|>[\s\S]*?<\/gml:description>))?\s*(?:<gml:descriptionReference\b[^>]*\/>)?/.exec(
      rest,
    )?.[0] ?? "";
  const at = description.trimEnd().length;
  if (/^\s*<gml:identifier\b/.test(rest.slice(at))) return rest;
  const indent = /^\s*/.exec(rest)?.[0] ?? "";
  const identifier = `<gml:identifier codeSpace="${OBJECTID_CODE_SPACE}">${objectid}</gml:identifier>`;
  return rest.slice(0, at) + indent + identifier + rest.slice(at);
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
      const features = reference("oldFeature", old) + reference("newFeature", next);
      // A transaction on features the export left out says nothing, and citydb-tool fails on it.
      if (features === "") return [];
      return [
        "\n      <vers:transaction>\n        <vers:Transaction>" +
          `\n          <vers:type>${type}</vers:type>` +
          features +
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

/**
 * The first export's CityModel holding the blocks where its own members were, then the
 * Versioning members; declares the Versioning namespace and schema.
 */
function assembled(
  frame: string,
  blocks: readonly string[],
  members: (core: string) => readonly string[],
): string {
  const root = /<((\w+:)?CityModel)\b([^>]*?)(\/?)>/.exec(frame);
  const name = root?.[1];
  if (root === null || name === undefined) return frame;
  const [tag, , prefix = "", , closed] = root;
  let attributes = root[3] ?? "";
  if (!attributes.includes(`"${VERSIONING_NAMESPACE}"`)) {
    attributes = attributes.replace(
      /\bxsi:schemaLocation="([^"]*)"/,
      (_, pairs: string) =>
        `xsi:schemaLocation="${pairs} ${VERSIONING_NAMESPACE} ${VERSIONING_SCHEMA}"`,
    );
    attributes += ` xmlns:vers="${VERSIONING_NAMESPACE}"`;
  }
  const open = root.index + tag.length;
  const end = closed === "/" ? open : frame.lastIndexOf(`</${name}>`);
  const inner = frame.slice(open, end);
  // Members come first in a CityModel, before appearances and Versioning members.
  const first = inner.search(/\n?[ \t]*<(?:\w+:)?cityObjectMember\b/);
  const rest = inner.replace(new RegExp(`\\n?[ \\t]*${MEMBER.source}`, "g"), "");
  const at = first < 0 ? rest.trimEnd().length : first;
  const lines = (items: readonly string[]) => items.map((item) => `\n  ${item}`).join("");
  return (
    frame.slice(0, root.index) +
    `<${name}${attributes}>` +
    rest.slice(0, at) +
    lines(blocks) +
    rest.slice(at).trimEnd() +
    lines(members(prefix)) +
    `\n</${name}>` +
    frame.slice(closed === "/" ? open : end + name.length + 3)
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
