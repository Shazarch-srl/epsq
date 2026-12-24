/**
 * The comparison of EPSq's geometry rules with val3dity (cases/val3dity/README.md): the same
 * polygons and solids in the format val3dity reads, and both validators' answers side by side.
 */
import type { GeometryTree, NewGeometry, NewPolygon, Vec3 } from "@epsq/geometry";
import { geometryDefects } from "@epsq/validation";

/** One polygon or solid as tu3djson holds it (https://github.com/tudelft3d/tu3djson). */
export interface Tu3dFeature {
  readonly type: "Polygon" | "Solid";
  readonly geometry: {
    readonly type: "MultiSurface" | "Solid";
    /** Per polygon its rings, as indices into `vertices`; a solid's are inside its one shell. */
    readonly boundaries: number[][][] | number[][][][];
    readonly vertices: readonly Vec3[];
  };
  /** The feature it is on, and its own id. */
  readonly properties: { readonly objectid: string; readonly id: string };
}

export interface Tu3dFile {
  readonly type: "tu3djson";
  readonly features: readonly Tu3dFeature[];
}

/** The part of a val3dity report the comparison reads; `id` is the feature's place in the file. */
export interface Val3dityReport {
  readonly val3dity_version: string;
  readonly parameters: Readonly<Record<string, number>>;
  readonly features: readonly {
    readonly id: string;
    readonly errors: readonly { readonly code: number; readonly info: string }[];
  }[];
}

/**
 * Every polygon alone and every solid of `trees`. val3dity looks at the folds of a surface only
 * when all those beside it are sound, so each polygon stands by itself to be examined.
 */
export function toTu3d(trees: Iterable<GeometryTree>): { polygons: Tu3dFile; solids: Tu3dFile } {
  const polygons: Tu3dFeature[] = [];
  const solids: Tu3dFeature[] = [];
  const visit = (tree: GeometryTree, seen: Set<string>) => {
    // Children first, as the rules read them: a polygon a solid shares is its surface's.
    for (const { feature } of tree.children) visit(feature, seen);
    for (const { geometry } of tree.geometries) {
      for (const polygon of geometry.polygons) {
        if (seen.has(polygon.objectid)) continue;
        seen.add(polygon.objectid);
        const { boundaries, vertices } = indexed([polygon]);
        polygons.push({
          type: "Polygon",
          geometry: { type: "MultiSurface", boundaries, vertices },
          properties: { objectid: tree.objectid, id: polygon.objectid },
        });
      }
      if (geometry.type === "Solid") {
        const { boundaries, vertices } = indexed(geometry.polygons);
        solids.push({
          type: "Solid",
          geometry: { type: "Solid", boundaries: [boundaries], vertices },
          properties: { objectid: tree.objectid, id: geometry.objectid },
        });
      }
    }
  };
  for (const tree of trees) visit(tree, new Set());
  return {
    polygons: { type: "tu3djson", features: polygons },
    solids: { type: "tu3djson", features: solids },
  };
}

/** Polygons as indices into the list of their corners; rings are open, as the format has them. */
function indexed(polygons: readonly NewPolygon[]) {
  const vertices: Vec3[] = [];
  const index = new Map<string, number>();
  const boundaries = polygons.map((p) =>
    [p.exterior, ...(p.interiors ?? [])].map((ring) =>
      ring.slice(0, -1).map((corner) => {
        const key = corner.join(" ");
        const known = index.get(key);
        if (known !== undefined) return known;
        index.set(key, vertices.push(corner) - 1);
        return vertices.length - 1;
      }),
    ),
  );
  return { boundaries, vertices };
}

/** What each validator says of one polygon or solid: codes, each with its measure or message. */
export interface Compared {
  readonly objectid: string;
  readonly id: string;
  readonly epsq: ReadonlyMap<number, string>;
  readonly val3dity: ReadonlyMap<number, string>;
}

/**
 * Both validators on each feature of `file`: EPSq's rules run on the file itself, val3dity's
 * answers come from its report. A polygon is judged by the errors of polygons (1xx, 2xx), a solid
 * by those of its shell (3xx on).
 */
export function compare(file: Tu3dFile, report: Val3dityReport): Compared[] {
  const reported = new Map(report.features.map((f) => [Number(f.id), f.errors]));
  return file.features.map((feature, place) => {
    const errors = reported.get(place);
    if (errors === undefined) throw new Error(`The report has no feature ${place}: another file?`);
    const findings = geometryDefects(treeOf(feature)).map(({ finding }) => finding);
    const own = (code: number) => code >= 300 === (feature.type === "Solid");
    return {
      ...feature.properties,
      epsq: new Map(
        findings.flatMap((f) => {
          const code = Number(f.details.val3dityCode);
          return own(code) ? [[code, f.message] as const] : [];
        }),
      ),
      val3dity: new Map(errors.map((e) => [e.code, e.info] as const)),
    };
  });
}

function treeOf({ geometry, properties }: Tu3dFeature): GeometryTree {
  const shell = (geometry.type === "Solid" ? geometry.boundaries[0] : geometry.boundaries) ?? [];
  const polygons = (shell as number[][][]).map((rings, i): NewPolygon => {
    const [exterior = [], ...interiors] = rings.map((ring) =>
      [...ring, ...ring.slice(0, 1)].map((v) => geometry.vertices[v] as Vec3),
    );
    return { objectid: String(i), exterior, interiors };
  });
  const { objectid, id } = properties;
  const read: NewGeometry =
    geometry.type === "Solid"
      ? { type: "Solid", objectid: id, shellObjectid: `${id}-shell`, polygons }
      : { type: "MultiSurface", objectid: id, polygons };
  return { objectid, geometries: [{ geometry: read }], children: [] };
}

/** How many polygons or solids each code was given to, by both validators or by one alone. */
export function tally(compared: readonly Compared[]) {
  const codes = new Set(compared.flatMap((c) => [...c.epsq.keys(), ...c.val3dity.keys()]));
  return [...codes]
    .sort((a, b) => a - b)
    .map((code) => {
      const count = (is: (c: Compared) => boolean) => compared.filter(is).length;
      return {
        code,
        both: count((c) => c.epsq.has(code) && c.val3dity.has(code)),
        epsqOnly: count((c) => c.epsq.has(code) && !c.val3dity.has(code)),
        val3dityOnly: count((c) => !c.epsq.has(code) && c.val3dity.has(code)),
      };
    });
}
