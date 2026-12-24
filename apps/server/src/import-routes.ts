import type { Context, Hono } from "hono";
import { draftCityGml, inspectionOf, openCityGml, parseCityGmlChoice } from "./citygml.ts";
import type { Editing } from "./editing.ts";
import {
  draftFootprints,
  openFootprints,
  parseFootprintMapping,
  suggestGround,
} from "./footprints.ts";
import { answer, type WriteGuard, writer } from "./http.ts";
import { draftImport, parseMapping, proposeMapping, readImportPackage } from "./imports.ts";
import type { ReadStore } from "./reads.ts";

/**
 * Files imported into the model: a package from Blender (ADR-0008), GeoJSON footprints and
 * CityGML (ADR-0038). Each is inspected, then turned into a draft change set.
 */
export function routeImports(
  app: Hono,
  deps: {
    readonly store: ReadStore;
    readonly editing: Editing;
    readonly guard: WriteGuard;
    /** A fresh unique suffix for the objectids of imported features. */
    readonly newId: () => string;
  },
) {
  const { store, editing, guard, newId } = deps;
  /** The uploaded package of a multipart form, or an answer saying what is wrong. */
  const upload = async (c: Context) => {
    const form = await c.req.formData().catch(() => undefined);
    const file = form?.get("package");
    if (!(file instanceof File))
      return {
        form,
        error: c.json({ error: "Send the package as the form field `package`." }, 400),
      };
    const read = readImportPackage(new Uint8Array(await file.arrayBuffer()), store.srid);
    if (!read.ok)
      return {
        form,
        error: c.json({ error: "This package cannot be imported.", details: read.problems }, 422),
      };
    return { form, pkg: read.value };
  };

  app.post("/imports/inspect", async (c) => {
    const { pkg, error } = await upload(c);
    if (pkg === undefined) return error;
    const { objects, ...rest } = pkg;
    return c.json({ ...rest, objects: proposeMapping(pkg, newId) });
  });

  app.post("/imports", async (c) => {
    const { person, refused } = writer(c, guard);
    if (person === undefined) return refused;
    const { form, pkg, error } = await upload(c);
    if (pkg === undefined) return error;
    const mapping = jsonField(form, "mapping");
    if (mapping === undefined) {
      return c.json({ error: "Send the mapping as JSON in the form field `mapping`." }, 400);
    }
    const parsed = parseMapping(mapping);
    if (typeof parsed === "string") return c.json({ error: parsed }, 400);
    const drafted = await draftImport(editing, {
      actor: person,
      person,
      pkg,
      mapping: parsed,
      intent: String(form?.get("intent") ?? ""),
    });
    return answer(c, drafted);
  });

  /** The uploaded GeoJSON of a form, its footprints placed in the database CRS, or an answer. */
  const footprintsOf = async (c: Context) => {
    const form = await c.req.formData().catch(() => undefined);
    const upload = form?.get("file");
    if (!(upload instanceof File)) {
      return { error: c.json({ error: "Send the GeoJSON file as the form field `file`." }, 400) };
    }
    const read = await openFootprints(store, new Uint8Array(await upload.arrayBuffer()));
    if (!read.ok) {
      return { error: c.json({ error: read.error, details: read.details }, 422) };
    }
    return { form, name: upload.name, ...read.value };
  };

  app.post("/imports/footprints/inspect", async (c) => {
    const read = await footprintsOf(c);
    if (read.error !== undefined) return read.error;
    const { file, placed, skipped } = read;
    const ground = placed.every((p) => p.source.ground !== undefined)
      ? undefined
      : await suggestGround(store, placed);
    return c.json({
      name: read.name,
      crs: `EPSG:${file.srid}`,
      checksum: file.checksum,
      footprints: placed.map(({ source, footprint }) => ({
        index: source.index,
        label: source.label,
        area: footprint.area,
        numbers: source.numbers,
        ...(source.ground === undefined ? {} : { ground: source.ground }),
      })),
      skipped,
      ...(ground === undefined ? {} : { ground }),
    });
  });

  app.post("/imports/footprints", async (c) => {
    const { person, refused } = writer(c, guard);
    if (person === undefined) return refused;
    const read = await footprintsOf(c);
    if (read.error !== undefined) return read.error;
    const mapping = jsonField(read.form, "mapping");
    if (mapping === undefined) {
      return c.json({ error: "Send the mapping as JSON in the form field `mapping`." }, 400);
    }
    const parsed = parseFootprintMapping(mapping);
    if (typeof parsed === "string") return c.json({ error: parsed }, 400);
    const drafted = await draftFootprints(editing, {
      registry: store.registry,
      actor: person,
      person,
      file: read.file,
      fileName: read.name,
      placed: read.placed,
      mapping: parsed,
      intent: String(read.form?.get("intent") ?? ""),
      newId,
    });
    return answer(c, drafted);
  });

  /** The uploaded CityGML file of a form, read and checked against the database, or an answer. */
  const cityGmlOf = async (c: Context) => {
    const form = await c.req.formData().catch(() => undefined);
    const upload = form?.get("file");
    if (!(upload instanceof File)) {
      return { error: c.json({ error: "Send the CityGML file as the form field `file`." }, 400) };
    }
    const opened = await openCityGml(store, new Uint8Array(await upload.arrayBuffer()), newId);
    if (!opened.ok) {
      return { error: c.json({ error: opened.error, details: opened.details }, 422) };
    }
    return { form, name: upload.name, opened: opened.value };
  };

  app.post("/imports/citygml/inspect", async (c) => {
    const read = await cityGmlOf(c);
    if (read.error !== undefined) return read.error;
    return c.json(inspectionOf(store, read.name, read.opened));
  });

  app.post("/imports/citygml", async (c) => {
    const { person, refused } = writer(c, guard);
    if (person === undefined) return refused;
    const read = await cityGmlOf(c);
    if (read.error !== undefined) return read.error;
    const choice = parseCityGmlChoice(jsonField(read.form, "mapping"));
    if (typeof choice === "string") return c.json({ error: choice }, 400);
    const drafted = await draftCityGml(editing, store, {
      actor: person,
      person,
      opened: read.opened,
      fileName: read.name,
      choice: { ...choice, intent: String(read.form?.get("intent") ?? "") },
    });
    return answer(c, drafted);
  });
}

/** A form field holding JSON; undefined when it is missing or not JSON. */
function jsonField(form: FormData | undefined, name: string): unknown {
  try {
    return JSON.parse(String(form?.get(name) ?? ""));
  } catch {
    return undefined;
  }
}
