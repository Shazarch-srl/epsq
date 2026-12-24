/**
 * One feature of a CityGML 3.0 file (OGC 21-006r2, GML encoding), with everything it contains,
 * as a `create-feature` tree and attribute values. The registry says which classes and
 * properties there are (ADR-0002). What EPSq cannot keep is listed, never dropped in silence
 * (ADR-0038).
 */
import {
  featureObjectids,
  type LeftOut,
  type NewFeature,
  type NewGeometry,
  type PropertyInput,
  parseOperation,
} from "@epsq/core";
import {
  effectiveProperties,
  effectiveType,
  isSubclass,
  type PropertyDef,
  propertyDef,
  type Registry,
} from "@epsq/schema";
import { type Qualify, readValue } from "./attributes.ts";
import { type GeometryContext, readGeometry } from "./geometry.ts";
import { type LeftOutList, leftOutList } from "./left-out.ts";
import { GML, gmlId, localHref, type XmlElement } from "./xml.ts";

/** Every value of one property of one feature. */
export interface FileValues {
  readonly objectid: string;
  readonly property: string;
  readonly values: readonly PropertyInput[];
}

/** One of the file's top-level features, with everything it contains. */
export interface FileFeature {
  /** Its first name in the file, when it has one. */
  readonly name?: string;
  readonly feature: NewFeature;
  readonly values: readonly FileValues[];
  readonly leftOut: readonly LeftOut[];
  /** Why it cannot be imported at all; unset when it can. */
  readonly problem?: string;
}

/** What reading a feature needs of the file around it. */
export interface FeatureContext extends GeometryContext {
  readonly registry: Registry;
  readonly qualify: Qualify;
  /** The `gml:id`s more than one element of the file has. */
  readonly repeated: ReadonlySet<string>;
}

/** Each kind of generic attribute (OGC 20-010, Generics) and the data type 3DCityDB gives it. */
const GENERIC_TYPES: ReadonlyMap<string, string> = new Map([
  ["StringAttribute", "core:String"],
  ["IntAttribute", "core:Integer"],
  ["DoubleAttribute", "core:Double"],
  ["DateAttribute", "core:Timestamp"],
  ["UriAttribute", "core:URI"],
  ["MeasureAttribute", "core:Measure"],
  ["CodeAttribute", "core:Code"],
]);
/** The geometry a property's target in the 3DCityDB metadata takes, of those EPSq writes. */
const GEOMETRY_TYPES: ReadonlyMap<string, NewGeometry["type"]> = new Map([
  ["core:MultiSurface", "MultiSurface"],
  ["core:AbstractSolid", "Solid"],
]);
const NOT_YET = "EPSq does not write it yet";

/** An element's name as the person is told it: `bldg:address`, `gml:metaDataProperty`. */
export function shownName(qualify: Qualify, element: XmlElement): string {
  if (element.uri === GML) return `gml:${element.name}`;
  const name = qualify(element);
  return name.includes(":") ? name : `${name} (${element.uri || "no namespace"})`;
}

/** Read the top-level feature `element`; undefined when its class is not in the database. */
export function readFeature(
  context: FeatureContext,
  element: XmlElement,
  file: LeftOutList,
): FileFeature | undefined {
  const { registry, qualify, repeated } = context;
  const leftOut = leftOutList();
  const values = new Map<string, FileValues>();
  const problems: string[] = [];

  const addValue = (objectid: string, property: string, value: PropertyInput) => {
    const key = JSON.stringify([objectid, property]);
    const earlier = values.get(key)?.values ?? [];
    values.set(key, { objectid, property, values: [...earlier, value] });
  };

  const featureOf = (el: XmlElement, list: LeftOutList, owner?: string): NewFeature | undefined => {
    const className = qualify(el);
    const known = registry.classes.get(className);
    if (known === undefined || known.isAbstract) {
      list.add(shownName(qualify, el), "the database has no such class", owner);
      return undefined;
    }
    const objectid = gmlId(el) ?? context.newId();
    if (repeated.has(objectid)) problems.push(`The file has more than one ${objectid}.`);
    const parts = {
      objectid,
      className,
      geometries: [] as NewFeature["geometries"][number][],
      children: [] as NewFeature["children"][number][],
      references: [] as NonNullable<NewFeature["references"]>[number][],
    };
    const declared = new Map(
      (effectiveProperties(registry, className) ?? []).map((p) => [`${p.namespace}:${p.name}`, p]),
    );
    for (const child of el.children) {
      // The envelope is computed again from the geometry when the feature is written.
      if (child.uri === GML && child.name === "boundedBy") continue;
      const property = qualify(child);
      const def = declared.get(property);
      const leave = (why: string) => leftOut.add(shownName(qualify, child), why, objectid);
      if (property === "core:genericAttribute") genericAttribute(child, className, objectid);
      else if (def === undefined) leave(`a ${className} in the database has no such property`);
      else if (def.column !== undefined) column(child, property, leave);
      else contained(child, { property, def, parts, leave });
    }
    const { references, ...tree } = parts;
    return references.length === 0 ? tree : { ...tree, references };
  };

  /** A property 3DCityDB keeps in the feature's own row, which the commit writes. */
  const column = (el: XmlElement, property: string, leave: (why: string) => void) => {
    if (property === "core:terminationDate") {
      problems.push(`It is an earlier version, ended on ${el.text}.`);
    } else if (property === "core:creationDate") {
      leave("the database dates each version when it is committed");
    } else leave(NOT_YET);
  };

  const contained = (
    el: XmlElement,
    into: {
      readonly property: string;
      readonly def: PropertyDef;
      readonly parts: {
        readonly objectid: string;
        geometries: NewFeature["geometries"][number][];
        children: NewFeature["children"][number][];
        references: NonNullable<NewFeature["references"]>[number][];
      };
      leave(why: string): void;
    },
  ) => {
    const { property, def, parts, leave } = into;
    const [object] = el.children;
    const table = effectiveType(registry, def.type ?? "")?.join?.table;
    if (table === "feature" && def.target !== undefined) {
      if (object === undefined) {
        const target = context.byId.get(localHref(el) ?? "");
        if (target === undefined) {
          leave("it links to no feature of the file");
        } else if (!isSubclass(registry, qualify(target), def.target)) {
          leave(`it links to a ${qualify(target)}, which cannot be there`);
        } else parts.references.push({ property, objectid: gmlId(target) as string });
        return;
      }
      const feature = featureOf(object, leftOut, parts.objectid);
      if (feature === undefined) return;
      if (isSubclass(registry, feature.className, def.target)) {
        parts.children.push({ property, feature });
      } else leave(`it holds a ${feature.className}, which cannot be there`);
      return;
    }
    if (table === "geometry_data") {
      const type = GEOMETRY_TYPES.get(def.target ?? "");
      const lod = /^lod([0-4])/.exec(def.name)?.[1];
      if (object === undefined || lod === undefined || type === undefined) {
        leave("EPSq writes surfaces and solids, not points, lines or meshes");
        return;
      }
      const read = readGeometry(object, type, context);
      if (!read.ok) {
        leave(read.why);
        return;
      }
      for (const { what, why } of read.changed) leftOut.add(what, why, parts.objectid);
      parts.geometries.push({ property, lod, geometry: read.geometry });
      return;
    }
    if (table !== undefined) {
      leave(NOT_YET);
      return;
    }
    const read = readValue(registry, qualify, def, el);
    if (read.ok) addValue(parts.objectid, property, read.value);
    else leave(read.why);
  };

  const genericAttribute = (el: XmlElement, className: string, objectid: string) => {
    const [object] = el.children;
    const part = (name: string) => object?.children.find((c) => c.name === name);
    const name = part("name")?.text ?? "";
    const value = part("value");
    const type = GENERIC_TYPES.get(object?.name ?? "");
    const what = `gen:${name || (object?.name ?? "GenericAttribute")}`;
    const def = propertyDef(registry, className, `gen:${name}`, type);
    if (type === undefined || value === undefined || def === undefined) {
      leftOut.add(what, "EPSq writes generic attributes with a name and one value", objectid);
      return;
    }
    const read = readValue(registry, qualify, def, value);
    if (read.ok) addValue(objectid, what, read.value);
    else leftOut.add(what, read.why, objectid);
  };

  const feature = featureOf(element, file);
  if (feature === undefined) return undefined;
  const ids = featureObjectids(feature);
  if (new Set(ids).size === ids.length) {
    const checked = parseOperation("create-feature", { feature });
    if (!checked.ok && checked.error.code === "invalid-params")
      problems.push(checked.error.message);
  }
  const names = [...values.values()].find(
    (v) => v.objectid === feature.objectid && v.property === "core:name",
  );
  const name = names?.values[0]?.value;
  return {
    ...(name === undefined ? {} : { name: String(name) }),
    feature,
    values: [...values.values()],
    leftOut: leftOut.all(),
    ...(problems.length === 0 ? {} : { problem: [...new Set(problems)].join(" ") }),
  };
}
