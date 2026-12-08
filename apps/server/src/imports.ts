/**
 * Import packages from Blender (ADR-0008, docs/architecture/blender-interop.md): read and check
 * one, propose how its objects map to CityGML, and turn a mapping into a draft change set
 * whose source is the package. Only buildings are mapped so far.
 */
import { createHash } from "node:crypto";
import { SOURCE_KINDS, type SourceKind } from "@epsq/core";
import {
  type MeshSurfaceKind,
  meshBuilding,
  type NewFeature,
  readGlb,
  type Triangle,
  type Vec3,
  zUp,
} from "@epsq/geometry";
import type { Actor, ChangeSetView, Editing } from "./editing.ts";
import type { Outcome } from "./transaction.ts";
import { readZip } from "./zip.ts";

export const PACKAGE_FORMAT = "epsq-import-package";
/** The class objects map to; the mesh tool makes buildings only. */
const BUILDING = "bldg:Building";
/** A package records data people made: a model is named as the agent, never as a source. */
const PACKAGE_SOURCE_KINDS: readonly SourceKind[] = SOURCE_KINDS.filter((k) => k !== "llm");

export interface PackageSource {
  readonly title: string;
  readonly kind: SourceKind;
  readonly capturedAt?: string;
  readonly accuracyMeters?: number;
  readonly license?: string;
  readonly blenderFile?: { readonly name: string; readonly sha256?: string };
}

export interface PackageObject {
  readonly node: number;
  readonly name: string;
  /** The class the package suggests, advisory only. */
  readonly hint?: string;
  /** Triangles in the database CRS. */
  readonly triangles: readonly Triangle[];
}

export interface ImportPackage {
  readonly crs: string;
  readonly source: PackageSource;
  readonly objects: readonly PackageObject[];
  /** `sha256:` and the hex digest of the package file. */
  readonly checksum: string;
}

/** The package in `bytes`, checked against the database CRS, or every problem found. */
export function readImportPackage(
  bytes: Uint8Array,
  srid: number,
): { ok: true; value: ImportPackage } | { ok: false; problems: string[] } {
  const zip = readZip(bytes);
  if (!zip.ok) return { ok: false, problems: [zip.problem] };
  const manifestBytes = zip.files.get("manifest.json");
  const glb = zip.files.get("geometry.glb");
  if (manifestBytes === undefined || glb === undefined) {
    return { ok: false, problems: ["A package holds manifest.json and geometry.glb."] };
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  } catch {
    return { ok: false, problems: ["manifest.json is not JSON."] };
  }
  const m = isRecord(manifest) ? manifest : {};
  const problems: string[] = [];
  if (m.format !== PACKAGE_FORMAT || m.version !== 1) {
    problems.push(`manifest.json must say format "${PACKAGE_FORMAT}", version 1.`);
  }
  const crs = `EPSG:${srid}`;
  if (m.crs !== crs) {
    problems.push(
      `The package is in ${String(m.crs)}; this model is in ${crs}. Reproject it first.`,
    );
  }
  if (m.units !== "m") problems.push('units must be "m".');
  const origin = m.origin;
  const validOrigin =
    Array.isArray(origin) && origin.length === 3 && origin.every((c) => Number.isFinite(c));
  if (!validOrigin) problems.push("origin must be [x, y, z] in the package CRS.");
  const s = isRecord(m.source) ? m.source : {};
  const title = typeof s.title === "string" ? s.title.trim() : "";
  if (title === "") problems.push("source.title is required: say what the geometry was made from.");
  const kind = (s.kind ?? "import") as SourceKind;
  if (!PACKAGE_SOURCE_KINDS.includes(kind))
    problems.push(`source.kind must be one of ${PACKAGE_SOURCE_KINDS.join(", ")}.`);
  const read = readGlb(glb);
  if (!read.ok) problems.push(read.problem);
  if (problems.length > 0 || !read.ok || !validOrigin) return { ok: false, problems };

  const [ox, oy, oz] = origin as unknown as Vec3;
  const place = (p: Vec3): Vec3 => {
    const [x, y, z] = zUp(p);
    return [x + ox, y + oy, z + oz];
  };
  const hints = new Map<number, string>();
  for (const o of Array.isArray(m.objects) ? m.objects : []) {
    const hint = isRecord(o) && isRecord(o.hint) ? o.hint.class : undefined;
    if (isRecord(o) && typeof o.node === "number" && typeof hint === "string")
      hints.set(o.node, hint);
  }
  const blend = isRecord(s.blenderFile) ? s.blenderFile : undefined;
  return {
    ok: true,
    value: {
      crs,
      source: {
        title,
        kind,
        ...(typeof s.capturedAt === "string" ? { capturedAt: s.capturedAt } : {}),
        ...(typeof s.accuracyMeters === "number" && s.accuracyMeters >= 0
          ? { accuracyMeters: s.accuracyMeters }
          : {}),
        ...(typeof s.license === "string" ? { license: s.license } : {}),
        ...(blend !== undefined && typeof blend.name === "string"
          ? {
              blenderFile: {
                name: blend.name,
                ...(typeof blend.sha256 === "string" ? { sha256: blend.sha256 } : {}),
              },
            }
          : {}),
      },
      objects: read.objects.map((o) => {
        const hint = hints.get(o.node);
        return {
          node: o.node,
          name: o.name,
          ...(hint === undefined ? {} : { hint }),
          triangles: o.triangles.map((t) => [place(t[0]), place(t[1]), place(t[2])] as Triangle),
        };
      }),
      checksum: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    },
  };
}

/** How one package object becomes a feature; objects left out are not imported. */
export interface ObjectMapping {
  readonly node: number;
  readonly objectid: string;
  readonly lod: 2 | 3;
}

export interface ObjectProposal {
  readonly node: number;
  readonly name: string;
  readonly triangles: number;
  readonly hint?: string;
  /** What the object would become, or why it cannot become anything. */
  readonly proposal:
    | {
        readonly class: string;
        readonly objectid: string;
        readonly lod: 2 | 3;
        readonly surfaces: Readonly<Record<MeshSurfaceKind, number>>;
        readonly closed: boolean;
        readonly note?: string;
      }
    | { readonly problem: string };
}

/** A proposed mapping for every object: a building at LoD 2 with a fresh objectid. */
export function proposeMapping(pkg: ImportPackage, newId: () => string): ObjectProposal[] {
  return pkg.objects.map((o) => {
    const objectid = `epsq-${slug(o.name)}-${newId().slice(0, 8)}`;
    const made = meshBuilding({ objectid, triangles: o.triangles, lod: 2 });
    const base = {
      node: o.node,
      name: o.name,
      triangles: o.triangles.length,
      ...(o.hint === undefined ? {} : { hint: o.hint }),
    };
    if (!made.ok) return { ...base, proposal: { problem: made.problem } };
    const differs = o.hint !== undefined && o.hint.split(":").at(-1) !== "Building";
    return {
      ...base,
      proposal: {
        class: BUILDING,
        objectid,
        lod: 2,
        surfaces: made.building.counts,
        closed: made.building.closed,
        ...(differs ? { note: `Suggested as ${o.hint}; only buildings are imported so far.` } : {}),
      },
    };
  });
}

/**
 * A draft change set creating the mapped objects, sourced from the package: opened by
 * `actor`, the source registered for `person`, validated.
 */
export async function draftImport(
  editing: Editing,
  input: {
    readonly actor: Actor;
    readonly person: string;
    readonly pkg: ImportPackage;
    readonly mapping: readonly ObjectMapping[];
    readonly intent: string;
  },
): Promise<Outcome<ChangeSetView & { readonly created: readonly string[] }>> {
  const { actor, person, pkg, mapping } = input;
  const features: { feature: NewFeature; inputs: object }[] = [];
  const seen = new Set<string>();
  for (const m of mapping) {
    const object = pkg.objects.find((o) => o.node === m.node);
    if (object === undefined) return invalid(`The package has no object at node ${m.node}.`);
    if (m.objectid === "" || seen.has(m.objectid))
      return invalid(`${m.objectid || "An objectid"} is empty or repeated.`);
    seen.add(m.objectid);
    const made = meshBuilding({ objectid: m.objectid, triangles: object.triangles, lod: m.lod });
    if (!made.ok) return invalid(`${object.name}: ${made.problem}`);
    features.push({
      feature: made.building.feature,
      inputs: {
        package: pkg.checksum,
        object: object.name,
        node: object.node,
        lod: m.lod,
        ...(pkg.source.blenderFile === undefined ? {} : { blenderFile: pkg.source.blenderFile }),
      },
    });
  }
  if (features.length === 0) return invalid("Map at least one object.");
  const intent = input.intent.trim() || `Import ${pkg.source.title}`;

  const { blenderFile: _, ...source } = pkg.source;
  const created = await editing.createSource(person, {
    ...source,
    crs: pkg.crs,
    checksum: pkg.checksum,
  });
  if (!created.ok) return created;
  const opened = await editing.create(actor, intent);
  if (!opened.ok) return opened;
  const id = opened.value.changeSet.id;
  const linked = await editing.addSource(actor, id, created.value.id);
  if (!linked.ok) return linked;
  const appended = await editing.appendAll(
    actor,
    id,
    features.map((f) => ({
      name: "create-feature",
      params: {
        feature: f.feature,
        generator: { tool: "epsq import", version: "1", inputs: f.inputs },
      },
    })),
  );
  if (!appended.ok) return appended;
  const validated = await editing.validate(actor, id);
  if (!validated.ok) return validated;
  return {
    ok: true,
    value: { ...validated.value, created: features.map((f) => f.feature.objectid) },
  };
}

/** A mapping from a request body, or why it is not one. */
export function parseMapping(value: unknown): ObjectMapping[] | string {
  if (!Array.isArray(value)) return "mapping lists objects as {node, objectid, lod}.";
  const out: ObjectMapping[] = [];
  for (const m of value) {
    if (!isRecord(m) || typeof m.node !== "number" || typeof m.objectid !== "string") {
      return "Each mapped object has a node number and an objectid.";
    }
    if (m.lod !== undefined && m.lod !== 2 && m.lod !== 3) return "lod is 2 or 3.";
    out.push({ node: m.node, objectid: m.objectid.trim(), lod: m.lod === 3 ? 3 : 2 });
  }
  return out;
}

/** A name fit for an objectid: lower case letters, digits and dashes. */
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "object";

const invalid = (error: string): Outcome<never> => ({ ok: false, status: 400, error });
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
