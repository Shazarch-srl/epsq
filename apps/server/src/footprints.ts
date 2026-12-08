/**
 * Building footprints from a GeoJSON file (RFC 7946, docs/architecture/footprint-import.md):
 * each polygon, courtyards included, becomes an LoD 1 building, a block with a flat roof (OGC 20-010, "Levels of
 * Detail"), in a draft change set sourced from the file. The person picks the height (a
 * property of the file or one value) and the ground; the feature's `name` property, if any,
 * becomes the building's name. Nothing else is read from the properties.
 */
import { createHash } from "node:crypto";
import { FOOTPRINT_IMPORT } from "@epsq/core";
import { buildBuilding, type Footprint, toFootprint, type Vec2 } from "@epsq/geometry";
import { editableAs, effectiveProperties, type Registry } from "@epsq/schema";
import type { Actor, ChangeSetView, Editing } from "./editing.ts";
import type { ReadStore } from "./reads.ts";
import type { Outcome } from "./transaction.ts";

/** One change set is reviewed by a person: keep it to what one can review. */
export const MAX_FOOTPRINTS = 500;
/** RFC 7946 §4: coordinates are WGS 84 longitude and latitude unless the file says otherwise. */
const WGS84 = 4326;
/** How far around imported footprints (m) the features giving their ground height may be. */
const GROUND_MARGIN = 100;

/** A polygon of the file, as written, in the file's CRS. */
export interface FileFootprint {
  /** Position of the feature in the file, from 0. */
  readonly index: number;
  /** What the person knows the feature by: its name, its id, or its position. */
  readonly label: string;
  /** The feature's `name` property, given to the building as its name. */
  readonly name?: string;
  /** The outline, then its courtyards (inner rings). */
  readonly rings: readonly (readonly Vec2[])[];
  /** The lowest height of the outline when every corner has one. */
  readonly ground?: number;
  /** The feature's properties that are numbers, as height candidates. */
  readonly numbers: Readonly<Record<string, number>>;
  /** The feature's `id`, kept with the building's inputs to trace it back. */
  readonly id?: string | number;
}

export interface Skipped {
  readonly index: number;
  readonly label: string;
  readonly problem: string;
}

export interface FootprintFile {
  readonly srid: number;
  readonly footprints: readonly FileFootprint[];
  readonly skipped: readonly Skipped[];
  /** `sha256:` and the hex digest of the file. */
  readonly checksum: string;
}

/** The footprints of a GeoJSON file, or why the file cannot be read as one. */
export function readFootprints(
  bytes: Uint8Array,
): { ok: true; value: FootprintFile } | { ok: false; problems: string[] } {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { ok: false, problems: ["The file is not JSON."] };
  }
  if (!isRecord(json)) return { ok: false, problems: ["The file is not a GeoJSON object."] };
  const features =
    json.type === "FeatureCollection" && Array.isArray(json.features)
      ? json.features
      : json.type === "Feature"
        ? [json]
        : undefined;
  if (features === undefined) {
    return {
      ok: false,
      problems: ["The file is neither a GeoJSON Feature nor a FeatureCollection."],
    };
  }
  const srid = sridOf(json.crs);
  if (srid === undefined) {
    return {
      ok: false,
      problems: ['The file\'s "crs" names no EPSG code: remove it for WGS 84, or name one.'],
    };
  }
  const footprints: FileFootprint[] = [];
  const skipped: Skipped[] = [];
  features.forEach((feature: unknown, index) => {
    const f = isRecord(feature) ? feature : {};
    const properties = isRecord(f.properties) ? f.properties : {};
    const id = typeof f.id === "string" || typeof f.id === "number" ? f.id : undefined;
    const name = typeof properties.name === "string" ? properties.name.trim() : "";
    const label = name || (id === undefined ? `Feature ${index + 1}` : String(id));
    const read = polygonRings(f.geometry);
    if (typeof read === "string") {
      skipped.push({ index, label, problem: read });
      return;
    }
    const numbers = Object.fromEntries(
      Object.entries(properties).flatMap(([key, value]) => {
        const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
        return typeof n === "number" && Number.isFinite(n) ? [[key, n]] : [];
      }),
    );
    const heights = (read[0] ?? []).map((p) => p[2]);
    const ground = heights.every((z) => z !== undefined) ? Math.min(...heights) : undefined;
    footprints.push({
      index,
      label,
      ...(name === "" ? {} : { name }),
      rings: read.map((ring) => ring.map((p): Vec2 => [p[0], p[1]])),
      ...(ground === undefined ? {} : { ground }),
      numbers,
      ...(id === undefined ? {} : { id }),
    });
  });
  if (footprints.length + skipped.length === 0) {
    return { ok: false, problems: ["The file has no features."] };
  }
  if (footprints.length > MAX_FOOTPRINTS) {
    return {
      ok: false,
      problems: [
        `The file has ${footprints.length} footprints; import at most ${MAX_FOOTPRINTS} at a time, so each change set can be reviewed.`,
      ],
    };
  }
  const checksum = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  return { ok: true, value: { srid, footprints, skipped, checksum } };
}

/** The EPSG code of a GeoJSON `crs` member (the 2008 format, still common), WGS 84 without one. */
export function sridOf(crs: unknown): number | undefined {
  if (crs === undefined || crs === null) return WGS84;
  const name = isRecord(crs) && isRecord(crs.properties) ? crs.properties.name : undefined;
  if (typeof name !== "string") return undefined;
  if (/CRS84$/i.test(name)) return WGS84;
  // "EPSG:25833", "urn:ogc:def:crs:EPSG::25833", "http://www.opengis.net/def/crs/EPSG/0/25833".
  const code = /EPSG(?::+|\/\d+\/)(\d+)$/i.exec(name)?.[1];
  return code === undefined ? undefined : Number(code);
}

type Position = readonly [number, number, number?];

/** The rings of a Polygon (or a MultiPolygon of one), or why it is not a footprint. */
function polygonRings(geometry: unknown): Position[][] | string {
  if (!isRecord(geometry)) return "It has no geometry.";
  let rings: unknown = geometry.coordinates;
  if (geometry.type === "MultiPolygon") {
    if (!Array.isArray(rings) || rings.length !== 1) {
      return "It is a MultiPolygon of several polygons: split it into one feature per building.";
    }
    rings = rings[0];
  } else if (geometry.type !== "Polygon") {
    return `It is a ${String(geometry.type)}, not a Polygon.`;
  }
  if (!Array.isArray(rings) || rings.length === 0) return "Its polygon has no ring.";
  const read = rings.map((ring: unknown) => (Array.isArray(ring) ? ring.map(position) : []));
  if (read.some((ring) => ring.length === 0 || ring.some((p) => p === undefined))) {
    return "Its rings are not lists of [x, y] or [x, y, z] positions.";
  }
  return read as Position[][];
}

function position(value: unknown): Position | undefined {
  if (!Array.isArray(value) || value.length < 2 || !value.every(Number.isFinite)) return undefined;
  const [x, y, z] = value as number[];
  return z === undefined ? [x as number, y as number] : [x as number, y as number, z];
}

/** Where the height of each building comes from. */
export type HeightChoice = { readonly property: string } | { readonly value: number };

/** What the person chose: which footprints, their height, and the ground where the file has none. */
export interface FootprintMapping {
  readonly include: readonly number[];
  readonly height: HeightChoice;
  readonly ground?: number;
}

/** A footprint of the file in the database CRS, checked. */
export interface PlacedFootprint {
  readonly source: FileFootprint;
  readonly footprint: Footprint;
}

/**
 * Check each footprint, given its rings in the database CRS (`rings`, in the file's order):
 * the placed ones, and the ones that are not footprints, with why.
 */
export function placeFootprints(
  file: FootprintFile,
  rings: readonly (readonly (readonly Vec2[])[])[],
): { placed: PlacedFootprint[]; skipped: Skipped[] } {
  const placed: PlacedFootprint[] = [];
  const skipped: Skipped[] = [...file.skipped];
  file.footprints.forEach((source, i) => {
    const [outline = [], ...courtyards] = rings[i] ?? [];
    const checked = toFootprint(outline, courtyards);
    if (checked.ok) placed.push({ source, footprint: checked.footprint });
    else
      skipped.push({
        index: source.index,
        label: source.label,
        problem: checked.problems.map((p) => p.message).join(" "),
      });
  });
  skipped.sort((a, b) => a.index - b.index);
  return { placed, skipped };
}

/** A file's footprints, read and placed in the database CRS, with those that cannot be. */
export interface OpenedFootprints {
  readonly file: FootprintFile;
  readonly placed: readonly PlacedFootprint[];
  readonly skipped: readonly Skipped[];
}

/** Read a GeoJSON file and place its footprints in the database CRS, or say why not. */
export async function openFootprints(
  store: Pick<ReadStore, "srid" | "reproject">,
  bytes: Uint8Array,
): Promise<
  { ok: true; value: OpenedFootprints } | { ok: false; error: string; details?: readonly string[] }
> {
  const read = readFootprints(bytes);
  if (!read.ok)
    return { ok: false, error: "This file cannot be imported.", details: read.problems };
  const file = read.value;
  const rings = file.footprints.flatMap((f) => f.rings);
  // One call for every corner of the file.
  const flat =
    file.srid === store.srid ? rings.flat() : await store.reproject(rings.flat(), file.srid);
  if (flat === undefined) {
    return { ok: false, error: `EPSG:${file.srid} is not a CRS this database knows.` };
  }
  let at = 0;
  const placed = placeFootprints(
    file,
    file.footprints.map((f) =>
      f.rings.map((ring) => {
        at += ring.length;
        return flat.slice(at - ring.length, at);
      }),
    ),
  );
  return { ok: true, value: { file, ...placed } };
}

/**
 * The ground the footprints likely stand on: that of the features within 100 m of them, as
 * new footprints often go where nothing is modelled yet. Undefined where there are none.
 */
export async function suggestGround(
  store: Pick<ReadStore, "groundIn">,
  placed: readonly PlacedFootprint[],
): Promise<number | undefined> {
  const corners = placed.flatMap((p) => p.footprint.points);
  if (corners.length === 0) return undefined;
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  return store.groundIn([
    Math.min(...xs) - GROUND_MARGIN,
    Math.min(...ys) - GROUND_MARGIN,
    Math.max(...xs) + GROUND_MARGIN,
    Math.max(...ys) + GROUND_MARGIN,
  ]);
}

/** A mapping from a request body, or why it is not one. */
export function parseFootprintMapping(value: unknown): FootprintMapping | string {
  if (!isRecord(value)) return "mapping is {include, height, ground}.";
  const { include, height, ground } = value;
  if (!Array.isArray(include) || !include.every((i) => Number.isInteger(i))) {
    return "include lists the positions of the footprints to import.";
  }
  if (ground !== undefined && (typeof ground !== "number" || !Number.isFinite(ground))) {
    return "ground is a height in metres.";
  }
  if (!isRecord(height)) return "height is {property} or {value}.";
  const choice: HeightChoice | undefined =
    typeof height.property === "string"
      ? { property: height.property }
      : typeof height.value === "number" && Number.isFinite(height.value)
        ? { value: height.value }
        : undefined;
  if (choice === undefined) return "height is {property} or {value}.";
  return {
    include: include as number[],
    height: choice,
    ...(ground === undefined ? {} : { ground }),
  };
}

/**
 * A draft change set creating an LoD 1 building per chosen footprint, sourced from the file:
 * opened by `actor`, the source registered for `person`, validated.
 */
export async function draftFootprints(
  editing: Editing,
  input: {
    readonly registry: Registry;
    readonly actor: Actor;
    readonly person: string;
    readonly file: FootprintFile;
    readonly fileName: string;
    readonly placed: readonly PlacedFootprint[];
    readonly mapping: FootprintMapping;
    readonly intent: string;
    readonly newId: () => string;
  },
): Promise<Outcome<ChangeSetView & { readonly created: readonly string[] }>> {
  const { mapping, file } = input;
  const byIndex = new Map(input.placed.map((p) => [p.source.index, p]));
  const problems: string[] = [];
  const names: { readonly name: string; readonly params: unknown }[] = [];
  const creations = mapping.include.flatMap((index) => {
    const placed = byIndex.get(index);
    if (placed === undefined) {
      problems.push(`The file has no importable footprint at position ${index}.`);
      return [];
    }
    const { source, footprint } = placed;
    const height =
      "value" in mapping.height ? mapping.height.value : source.numbers[mapping.height.property];
    const ground = source.ground ?? mapping.ground;
    if (height === undefined || ground === undefined) {
      problems.push(
        `${source.label}: ${height === undefined ? `no ${"property" in mapping.height ? mapping.height.property : "height"}` : "no ground height"}.`,
      );
      return [];
    }
    const objectid = `epsq-${input.newId()}`;
    const made = buildBuilding({
      objectid,
      footprint,
      baseHeight: ground,
      eavesHeight: height,
      lod: 1,
      roof: { type: "flat" },
    });
    if (!made.ok) {
      problems.push(`${source.label}: ${made.problems.map((p) => p.message).join(" ")}`);
      return [];
    }
    if (source.name !== undefined) names.push(...naming(input.registry, made.feature, source.name));
    return [
      {
        feature: made.feature,
        generator: {
          ...FOOTPRINT_IMPORT,
          // The building tool's inputs, so the editor can reshape the building, and the file.
          inputs: {
            footprint: footprint.points,
            ...(footprint.holes === undefined ? {} : { courtyards: footprint.holes }),
            baseHeight: ground,
            eavesHeight: height,
            roof: "flat",
            lod: 1,
            file: file.checksum,
            feature: source.index,
            ...(source.id === undefined ? {} : { featureId: source.id }),
          },
        },
      },
    ];
  });
  if (problems.length > 0) {
    return {
      ok: false,
      status: 400,
      error: "Some footprints cannot be imported.",
      details: problems,
    };
  }
  if (creations.length === 0)
    return { ok: false, status: 400, error: "Choose at least one footprint." };

  const source = await editing.createSource(input.person, {
    title: input.fileName,
    kind: "dataset",
    crs: `EPSG:${file.srid}`,
    checksum: file.checksum,
  });
  if (!source.ok) return source;
  const intent = input.intent.trim() || `Import footprints from ${input.fileName}`;
  const opened = await editing.create(input.actor, intent);
  if (!opened.ok) return opened;
  const id = opened.value.changeSet.id;
  const linked = await editing.addSource(input.actor, id, source.value.id);
  if (!linked.ok) return linked;
  const appended = await editing.appendAll(input.actor, id, [
    ...creations.map((params) => ({ name: "create-feature", params })),
    ...names,
  ]);
  if (!appended.ok) return appended;
  const validated = await editing.validate(input.actor, id);
  if (!validated.ok) return validated;
  return {
    ok: true,
    value: { ...validated.value, created: creations.map((c) => c.feature.objectid) },
  };
}

/** CityGML's name of every object (OGC 20-010, AbstractObject `name`), as 3DCityDB stores it. */
const NAME = "core:name";

/** The operation naming a created building, when its class has a name it can be given. */
function naming(
  registry: Registry,
  feature: { objectid: string; className: string },
  name: string,
) {
  const def = effectiveProperties(registry, feature.className)?.find(
    (p) => `${p.namespace}:${p.name}` === NAME,
  );
  if (def?.type === undefined || editableAs(registry, def) !== "value") return [];
  return [
    {
      name: "set-property",
      params: {
        objectids: [feature.objectid],
        property: NAME,
        values: [{ type: def.type, value: name }],
      },
    },
  ];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
