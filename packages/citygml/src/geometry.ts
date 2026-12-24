/**
 * GML 3.2 surfaces and solids as the geometry EPSq writes (OGC 07-036 §§10-11): lists of
 * planar polygons, coordinates as the file gives them.
 */
import type { NewGeometry, NewPolygon, Vec3 } from "@epsq/geometry";
import { GML, gmlId, localHref, type XmlElement } from "./xml.ts";

/** What reading a geometry needs of the file around it. */
export interface GeometryContext {
  /** The CRS the file names for all of it, as written. */
  readonly crs: string | undefined;
  /** The file's elements by `gml:id`, which surfaces shared by a solid are found in. */
  readonly byId: ReadonlyMap<string, XmlElement>;
  readonly newId: () => string;
}

export type GeometryRead =
  | {
      readonly ok: true;
      readonly geometry: NewGeometry;
      /** What of the geometry is not kept as it was, once for each time. */
      readonly changed: readonly { readonly what: string; readonly why: string }[];
    }
  | { readonly ok: false; readonly why: string };

/** Thrown inside this module only: a geometry EPSq cannot read, for a reason of its own. */
class Unreadable extends Error {}
/**
 * Thrown inside this module only: a polygon with an outline that encloses nothing, as converters
 * leave slivers behind. The rest of its geometry stands without it.
 */
class Degenerate extends Error {}

/** Surfaces nest (composites, orientations, links) a few levels; past this, links go in circles. */
const MAX_DEPTH = 12;

/** The MultiSurface or Solid a geometry property holds, or why it cannot be read. */
export function readGeometry(
  element: XmlElement,
  type: NewGeometry["type"],
  context: GeometryContext,
): GeometryRead {
  const changed: { what: string; why: string }[] = [];
  const reader = polygonReader(context, (what, why) => changed.push({ what, why }));
  const id = (e: XmlElement) => gmlId(e) ?? context.newId();
  try {
    if (element.uri !== GML || element.name !== type) {
      throw new Unreadable(`EPSq does not read a gml:${element.name} here`);
    }
    reader.checkCrs(element);
    if (type === "MultiSurface") {
      const polygons = reader.members(element, 0);
      return {
        ok: true,
        geometry: { type, objectid: id(element), polygons },
        changed,
      };
    }
    if (element.children.some((c) => c.name === "interior")) {
      throw new Unreadable("EPSq does not read solids with hollows yet");
    }
    const shell = element.children.find((c) => c.name === "exterior")?.children[0];
    if (shell === undefined || !["Shell", "CompositeSurface"].includes(shell.name)) {
      throw new Unreadable("its solid has no shell in the file");
    }
    const polygons = reader.members(shell, 0);
    return {
      ok: true,
      geometry: { type, objectid: id(element), shellObjectid: id(shell), polygons },
      changed,
    };
  } catch (error) {
    if (error instanceof Unreadable) return { ok: false, why: error.message };
    throw error;
  }
}

function polygonReader(context: GeometryContext, change: (what: string, why: string) => void) {
  const checkCrs = (element: XmlElement) => {
    const named = element.attributes.get("srsName");
    if (named !== undefined && named !== context.crs) {
      throw new Unreadable(`it is in another CRS than the file, ${named}`);
    }
    const dimension = element.attributes.get("srsDimension");
    if (dimension !== undefined && dimension !== "3") throw new Unreadable("it has no heights");
  };

  /** The polygons of every `surfaceMember` of a multi-surface, composite or shell. */
  const members = (element: XmlElement, depth: number): NewPolygon[] => {
    const surfaces = element.children.flatMap((member) => {
      if (member.name === "surfaceMember") return [surfaceOf(member)];
      if (member.name === "surfaceMembers") return member.children;
      throw new Unreadable(`EPSq does not read gml:${member.name} in a gml:${element.name}`);
    });
    const read = surfaces.flatMap((surface) => surfacePolygons(surface, depth + 1));
    if (depth === 0 && read.length === 0) throw new Unreadable("it has no surfaces");
    return read;
  };

  /** The surface a property holds, or the one it links to. */
  const surfaceOf = (property: XmlElement): XmlElement => {
    const [own] = property.children;
    if (own !== undefined) return own;
    const link = localHref(property);
    const shared = link === undefined ? undefined : context.byId.get(link);
    if (shared === undefined) {
      throw new Unreadable(`it uses the surface ${link ?? "of another file"}, which is not here`);
    }
    return shared;
  };

  const surfacePolygons = (surface: XmlElement, depth: number): NewPolygon[] => {
    if (depth > MAX_DEPTH) throw new Unreadable("its surfaces link to each other in a circle");
    checkCrs(surface);
    switch (surface.uri === GML ? surface.name : "") {
      case "Polygon":
        try {
          return [polygon(surface)];
        } catch (error) {
          if (!(error instanceof Degenerate)) throw error;
          change("gml:Polygon", "its outline is open or has fewer than three corners");
          return [];
        }
      case "CompositeSurface":
        change("gml:CompositeSurface", "its polygons are kept, the grouping is not");
        return members(surface, depth);
      case "OrientableSurface": {
        const base = surface.children.find((c) => c.name === "baseSurface");
        if (base === undefined) throw new Unreadable("an oriented surface in it has no base");
        const polygons = surfacePolygons(surfaceOf(base), depth + 1);
        if (surface.attributes.get("orientation") !== "-") return polygons;
        change(
          "gml:OrientableSurface",
          "its polygons are kept, turned over, as surfaces of their own",
        );
        return polygons.map(reversed);
      }
      default:
        throw new Unreadable(`EPSq does not read a gml:${surface.name} yet`);
    }
  };

  /** The same polygon seen from behind: another surface, so it has an id of its own. */
  const reversed = (p: NewPolygon): NewPolygon => ({
    objectid: context.newId(),
    exterior: p.exterior.toReversed(),
    ...(p.interiors === undefined ? {} : { interiors: p.interiors.map((r) => r.toReversed()) }),
  });

  const polygon = (element: XmlElement): NewPolygon => {
    const ringsIn = (name: string) =>
      element.children.filter((c) => c.name === name).map((c) => ring(c.children[0]));
    const [exterior] = ringsIn("exterior");
    if (exterior === undefined) throw new Unreadable("a polygon in it has no outline");
    const interiors = ringsIn("interior");
    return {
      objectid: gmlId(element) ?? context.newId(),
      exterior,
      ...(interiors.length === 0 ? {} : { interiors }),
    };
  };

  const ring = (element: XmlElement | undefined): Vec3[] => {
    if (element?.name !== "LinearRing") throw new Unreadable("a ring in it is not a LinearRing");
    const points = element.children.flatMap((c) => {
      if (c.name !== "pos" && c.name !== "posList") {
        throw new Unreadable(`EPSq does not read coordinates in gml:${c.name}`);
      }
      checkCrs(c);
      const numbers = c.text.split(/\s+/).map(Number);
      if (numbers.length % 3 !== 0 || !numbers.every(Number.isFinite)) {
        throw new Unreadable("its coordinates are not all x, y, z");
      }
      return Array.from({ length: numbers.length / 3 }, (_, i) =>
        numbers.slice(i * 3, i * 3 + 3),
      ) as unknown as Vec3[];
    });
    const [first, last] = [points[0], points.at(-1)];
    if (points.length < 4 || !first?.every((n, i) => n === last?.[i])) {
      throw new Degenerate();
    }
    return points;
  };

  return { checkCrs, members };
}
