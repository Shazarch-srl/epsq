/** A CityGML 3.0 file read whole: its CRS, its features, and what of it EPSq does not keep. */
import { featureObjectids, type LeftOut, type NewFeature } from "@epsq/core";
import { type Registry, referencesIn } from "@epsq/schema";
import type { Qualify } from "./attributes.ts";
import { type FileFeature, type FileValues, readFeature, shownName } from "./features.ts";
import { leftOutList } from "./left-out.ts";
import { GML, gmlId, parseXml, type XmlElement } from "./xml.ts";

export interface CityGmlFile {
  /** The city model's own name. */
  readonly name?: string;
  /** The name of the file's CRS, as written (`srsName`); undefined when it gives none. */
  readonly crs?: string;
  readonly features: readonly FileFeature[];
  /** What the file holds beside its features. */
  readonly leftOut: readonly LeftOut[];
}

const CITYGML = /^http:\/\/www\.opengis\.net\/citygml\/(?:(\w+)\/)?(\d\.\d)$/;

/** Read a CityGML file, or say why it cannot be read as one. */
export function readCityGml(
  bytes: Uint8Array,
  registry: Registry,
  newId: () => string,
):
  | { readonly ok: true; readonly file: CityGmlFile }
  | { readonly ok: false; readonly why: string } {
  const parsed = parseXml(bytes);
  if (!parsed.ok) return parsed;
  const { root } = parsed;
  const version = CITYGML.exec(root.uri)?.[2];
  if (root.name !== "CityModel" || version === undefined) {
    return { ok: false, why: `It is not a CityGML file: it holds a ${root.name}.` };
  }
  if (version !== "3.0") {
    return {
      ok: false,
      why: `It is CityGML ${version}, and EPSq imports CityGML 3.0. Load it into the database with citydb-tool, or convert it to 3.0 first.`,
    };
  }
  const { byId, repeated, crs } = indexOf(root);
  const qualify = qualifier(registry);
  const context = { registry, qualify, byId, repeated, crs, newId };
  const leftOut = leftOutList();
  const name = root.children.find((c) => c.uri === GML && c.name === "name")?.text;
  const features = root.children.flatMap((member) => {
    if (member.uri === GML && ["boundedBy", "name"].includes(member.name)) return [];
    const [object] = member.children;
    if (member.name !== "cityObjectMember" || object === undefined) {
      leftOut.add(shownName(qualify, member), "it is on the whole file, and EPSq keeps features");
      return [];
    }
    return readFeature(context, object, leftOut) ?? [];
  });
  return {
    ok: true,
    file: {
      ...(name === undefined || name === "" ? {} : { name }),
      ...(crs === undefined ? {} : { crs }),
      features: withKnownReferences(
        registry,
        features,
        new Set(features.flatMap((f) => featureObjectids(f.feature))),
      ),
      leftOut: leftOut.all(),
    },
  };
}

/** The file's elements by id, the ids it repeats, and the CRS its envelope or geometry names. */
function indexOf(root: XmlElement) {
  const byId = new Map<string, XmlElement>();
  const repeated = new Set<string>();
  let crs: string | undefined;
  const visit = (element: XmlElement) => {
    const id = gmlId(element);
    if (id !== undefined && byId.has(id)) repeated.add(id);
    else if (id !== undefined) byId.set(id, element);
    crs ??= element.attributes.get("srsName");
    element.children.forEach(visit);
  };
  visit(root);
  return { byId, repeated, crs };
}

/**
 * Names elements as the registry does. 3DCityDB registers each CityGML module under a namespace
 * of its own, keeps what features inherit from GML in its core module, and an ADE under the
 * ADE's. A name in no registered namespace is left without a prefix.
 */
function qualifier(registry: Registry): Qualify {
  const aliasOf = (uri: string) => {
    if (uri === GML) return registry.namespaces.get(moduleUri("core"));
    const [standard, module] = CITYGML.exec(uri) ?? [];
    return registry.namespaces.get(standard === undefined ? uri : moduleUri(module ?? "core"));
  };
  return ({ uri, name }) => {
    const alias = aliasOf(uri);
    return alias === undefined ? name : `${alias}:${name}`;
  };
}

const moduleUri = (module: string) => `http://3dcitydb.org/3dcitydb/${module}/5.0`;

/**
 * The features without their links to features outside `known`, each such link listed as left
 * out: a link to something that is not imported would point nowhere.
 */
export function withKnownReferences(
  registry: Registry,
  features: readonly FileFeature[],
  known: ReadonlySet<string>,
): FileFeature[] {
  return features.map((file) => {
    const leftOut = leftOutList();
    const why = "it links to a feature that is not imported";
    const prune = (feature: NewFeature): NewFeature => {
      const { references, ...tree } = feature;
      const kept = (references ?? []).filter((r) => known.has(r.objectid));
      for (const r of references ?? []) {
        if (!known.has(r.objectid)) leftOut.add(r.property, why, feature.objectid);
      }
      return {
        ...tree,
        children: feature.children.map((c) => ({ ...c, feature: prune(c.feature) })),
        ...(kept.length === 0 ? {} : { references: kept }),
      };
    };
    const feature = prune(file.feature);
    const values = file.values.flatMap((v): FileValues[] => {
      const kept = v.values.filter((value) => {
        const links = referencesIn(registry, value).every((id) => known.has(id));
        if (!links) leftOut.add(v.property, why, v.objectid);
        return links;
      });
      return kept.length === 0 ? [] : [{ ...v, values: kept }];
    });
    return { ...file, feature, values, leftOut: [...file.leftOut, ...leftOut.all()] };
  });
}
