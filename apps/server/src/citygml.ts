/**
 * Importing a CityGML 3.0 file (ADR-0038, docs/architecture/imports.md): inspect it against the
 * database (its CRS, identifiers already there, content EPSq does not keep), and turn the
 * features a person chooses into a draft change set sourced from it. The file is read by
 * `@epsq/citygml`; nothing here changes a feature the model already has.
 */
import {
  type CityGmlFile,
  type FileFeature,
  readCityGml,
  withKnownReferences,
} from "@epsq/citygml";
import { CITYGML_IMPORT, featureObjectids, type LeftOut, MAX_OBJECTIDS } from "@epsq/core";
import { epsgCodesOf } from "@epsq/geometry";
import type { Actor, ChangeSetView, Editing } from "./editing.ts";
import type { ReadStore } from "./reads.ts";
import { checksumOf, draftFromFile } from "./sourced-draft.ts";
import type { Outcome } from "./transaction.ts";

/** One change set is reviewed by a person: keep it to what one can review. */
export const MAX_IMPORTED = 500;
/** Read into memory whole, several times its size: a district, not a city. */
const MAX_BYTES = 200 * 1024 * 1024;

/**
 * The file's CRS against the database's: `same`; `other`, which cannot be imported; or
 * `unknown`, when the file names none that EPSq recognizes and a person has to say.
 */
export type CrsMatch = "same" | "other" | "unknown";

/** A feature of the file as the inspection lists it. */
export interface InspectedFeature {
  readonly objectid: string;
  readonly className: string;
  readonly name?: string;
  /** Features inside it, whole tree down. */
  readonly contains: number;
  /** Why it cannot be imported; unset when it can. */
  readonly problem?: string;
}

export interface OpenedCityGml {
  readonly file: CityGmlFile;
  readonly checksum: string;
  readonly crs: CrsMatch;
  /** The file's features in its order, each with why it cannot be imported, if it cannot. */
  readonly features: readonly FileFeature[];
  /** Identifiers of the file, contained features' included, the model already has. */
  readonly current: ReadonlySet<string>;
}

/** Read a file and check it against the database, or say why it cannot be imported at all. */
export async function openCityGml(
  store: Pick<ReadStore, "registry" | "srid" | "crsParts" | "currentAmong">,
  bytes: Uint8Array,
  newId: () => string,
): Promise<
  { ok: true; value: OpenedCityGml } | { ok: false; error: string; details?: readonly string[] }
> {
  const error = "This file cannot be imported.";
  if (bytes.length > MAX_BYTES) {
    return {
      ok: false,
      error,
      details: ["It is over 200 MB. Load it into the database with citydb-tool, or split it."],
    };
  }
  const read = readCityGml(bytes, store.registry, () => `epsq-${newId()}`);
  if (!read.ok) return { ok: false, error, details: [read.why] };
  const { file } = read;
  if (file.features.length === 0) {
    return { ok: false, error, details: ["It has no features this database has a class for."] };
  }
  const ids = file.features.flatMap((f) => featureObjectids(f.feature));
  const current = new Set<string>();
  for (let at = 0; at < ids.length; at += MAX_OBJECTIDS) {
    for (const id of await store.currentAmong(ids.slice(at, at + MAX_OBJECTIDS))) current.add(id);
  }
  return {
    ok: true,
    value: {
      file,
      checksum: checksumOf(bytes),
      crs: await crsMatch(store, file.crs),
      features: file.features.map((f) => withConflict(f, current)),
      current,
    },
  };
}

/** The feature, refused when the model already has one of its identifiers. */
function withConflict(file: FileFeature, current: ReadonlySet<string>): FileFeature {
  const taken = featureObjectids(file.feature).filter((id) => current.has(id));
  const [first] = taken;
  if (file.problem !== undefined || first === undefined) return file;
  const problem =
    first === file.feature.objectid
      ? "The model already has a feature with this identifier."
      : `The model already has ${first}, which it contains${taken.length > 1 ? `, and ${taken.length - 1} more` : ""}.`;
  return { ...file, problem };
}

async function crsMatch(
  store: Pick<ReadStore, "srid" | "crsParts">,
  name: string | undefined,
): Promise<CrsMatch> {
  const [plan, height] = name === undefined ? [] : epsgCodesOf(name);
  if (plan === undefined) return "unknown";
  const file = height === undefined ? await store.crsParts(plan) : { plan, height };
  const own = await store.crsParts(store.srid);
  // Heights may go unnamed on either side; two that are named have to agree.
  const heightsAgree =
    file.height === undefined || own.height === undefined || file.height === own.height;
  return file.plan === own.plan && heightsAgree ? "same" : "other";
}

/** What the inspection answers of an opened file. */
export function inspectionOf(store: Pick<ReadStore, "srid">, name: string, opened: OpenedCityGml) {
  const { file, features } = opened;
  return {
    name,
    ...(file.crs === undefined ? {} : { crs: file.crs }),
    crsMatch: opened.crs,
    databaseCrs: `EPSG:${store.srid}`,
    features: features.map(
      ({ feature, name: called, problem }): InspectedFeature => ({
        objectid: feature.objectid,
        className: feature.className,
        ...(called === undefined ? {} : { name: called }),
        contains: featureObjectids(feature).length - 1,
        ...(problem === undefined ? {} : { problem }),
      }),
    ),
    leftOut: together([...file.leftOut, ...features.flatMap((f) => f.leftOut)]),
    limit: MAX_IMPORTED,
  };
}

/** Entries of several features as one list: the same content for the same reason once. */
function together(entries: readonly LeftOut[]): LeftOut[] {
  const byKey = new Map<string, LeftOut>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.what, entry.why]);
    const earlier = byKey.get(key);
    byKey.set(key, earlier ? { ...earlier, count: earlier.count + entry.count } : entry);
  }
  return [...byKey.values()];
}

/** What a person chose of a file. */
export interface CityGmlChoice {
  /** The top-level features to import, by objectid; every one that can be, when unset. */
  readonly include?: readonly string[];
  /**
   * The database CRS, given by a person who says the coordinates are in it, for a file that
   * names no CRS EPSq recognizes.
   */
  readonly crs?: string;
  readonly intent: string;
}

/**
 * A draft change set creating the chosen features with their attributes and relationships,
 * sourced from the file. Each creation records what of the file it does not hold, which the
 * review reports (`provenance.import-left-out`).
 */
export async function draftCityGml(
  editing: Editing,
  store: Pick<ReadStore, "registry" | "srid">,
  input: {
    readonly actor: Actor;
    readonly person: string;
    readonly opened: OpenedCityGml;
    readonly fileName: string;
    readonly choice: CityGmlChoice;
  },
): Promise<Outcome<ChangeSetView & { readonly created: readonly string[] }>> {
  const { opened, choice, fileName } = input;
  const { file } = opened;
  const databaseCrs = `EPSG:${store.srid}`;
  const problems: string[] = [];
  if (opened.crs === "other") {
    problems.push(
      `The file is in ${file.crs}, the database in ${databaseCrs}. Reproject the file first.`,
    );
  }
  if (opened.crs === "unknown" && choice.crs !== databaseCrs) {
    problems.push(
      `The file ${file.crs === undefined ? "names no CRS" : `names its CRS ${file.crs}, which EPSq does not recognize`}. Confirm that its coordinates are in ${databaseCrs}.`,
    );
  }
  const byId = new Map(opened.features.map((f) => [f.feature.objectid, f]));
  const include =
    choice.include ??
    opened.features.filter((f) => f.problem === undefined).map((f) => f.feature.objectid);
  const chosen = [...new Set(include)].flatMap((id) => {
    const feature = byId.get(id);
    if (feature === undefined) problems.push(`The file has no top-level feature ${id}.`);
    else if (feature.problem !== undefined) problems.push(`${id}: ${feature.problem}`);
    return feature ?? [];
  });
  if (problems.length > 0) {
    return { ok: false, status: 400, error: "This file cannot be imported so.", details: problems };
  }
  if (chosen.length === 0) return { ok: false, status: 400, error: "Choose at least one feature." };
  if (chosen.length > MAX_IMPORTED) {
    return {
      ok: false,
      status: 400,
      error: `Import at most ${MAX_IMPORTED} features at a time, so each change set can be reviewed; ${chosen.length} are chosen.`,
    };
  }

  // A link may also name a feature of the file imported before.
  const known = new Set([...opened.current, ...chosen.flatMap((f) => featureObjectids(f.feature))]);
  const imported = withKnownReferences(store.registry, chosen, known);
  return draftFromFile(editing, {
    actor: input.actor,
    person: input.person,
    source: {
      title: file.name === undefined ? fileName : `${fileName} (${file.name})`,
      kind: "dataset",
      crs: databaseCrs,
      checksum: opened.checksum,
    },
    intent: choice.intent.trim() || `Import ${fileName}`,
    operations: [
      ...imported.map(({ feature, leftOut }) => ({
        name: "create-feature",
        params: {
          feature,
          generator: {
            ...CITYGML_IMPORT,
            inputs: {
              file: opened.checksum,
              ...(file.crs === undefined ? {} : { crs: file.crs }),
              ...(opened.crs === "unknown" ? { crsConfirmed: databaseCrs } : {}),
              leftOut,
              fileLeftOut: file.leftOut,
            },
          },
        },
      })),
      ...valuesTogether(imported),
    ],
    created: imported.map((f) => f.feature.objectid),
  });
}

/** One `set-property` per value a property takes in the file, on all the features that have it. */
function valuesTogether(features: readonly FileFeature[]) {
  const groups = new Map<string, { objectids: string[]; property: string; values: unknown }>();
  for (const { objectid, property, values } of features.flatMap((f) => f.values)) {
    const key = JSON.stringify([property, values]);
    const group = groups.get(key) ?? { objectids: [], property, values };
    group.objectids.push(objectid);
    groups.set(key, group);
  }
  return [...groups.values()].map((params) => ({ name: "set-property", params }));
}

/** A choice from a request body, or why it is not one. */
export function parseCityGmlChoice(value: unknown): Omit<CityGmlChoice, "intent"> | string {
  if (typeof value !== "object" || value === null)
    return "Send the mapping, {include, crs}, as JSON in the form field `mapping`.";
  const { include, crs } = value as Record<string, unknown>;
  if (
    include !== undefined &&
    !(Array.isArray(include) && include.every((id): id is string => typeof id === "string"))
  ) {
    return "include lists the objectids of the features to import.";
  }
  if (crs !== undefined && typeof crs !== "string") return "crs names the CRS, as EPSG:25833.";
  return {
    ...(include === undefined ? {} : { include }),
    ...(crs === undefined ? {} : { crs }),
  };
}
