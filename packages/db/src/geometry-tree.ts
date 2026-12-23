/**
 * A current feature's geometry and that of the features it contains, read back in the form
 * geometry checks take (`GeometryTree`), so defects already in the data can be found and told
 * from those a change makes (roadmap R5).
 */
import type { GeometryTree, NewGeometry, NewPolygon } from "@epsq/geometry";
import type { Queryable } from "./queryable.ts";

interface Row {
  readonly id: string;
  readonly parent: string | null;
  readonly property: string | null;
  readonly objectid: string;
  readonly solid: boolean | null;
  /** 3DCityDB's geometry_properties: the geometry's objectId and its polygons' by index. */
  readonly properties: GeometryProperties | null;
  readonly polygons: { readonly coordinates: number[][][] }[] | null;
}

interface GeometryProperties {
  readonly objectId?: string;
  readonly children?: readonly {
    readonly type?: number;
    readonly objectId?: string;
    readonly geometryIndex?: number;
  }[];
}

/**
 * The current feature `objectid` and the current features it contains, each with its polygon
 * geometries (a solid's polygons repeat those of its boundary surfaces, under the same ids).
 * Undefined when the feature has no current version.
 */
export async function readGeometryTree(
  db: Queryable,
  objectid: string,
): Promise<GeometryTree | undefined> {
  const { rows } = await db.query<Row>(
    `with recursive tree (id, parent, property) as (
       select f.id, null::bigint, null::text from citydb.feature f
        where f.objectid = $1 and f.termination_date is null
       union all
       select p.val_feature_id, t.id, n.alias || ':' || p.name
         from tree t join citydb.property p on p.feature_id = t.id
         join citydb.namespace n on n.id = p.namespace_id
         join citydb.feature c on c.id = p.val_feature_id and c.termination_date is null
        where p.val_relation_type = 1)
     select t.id::text, t.parent::text, t.property, f.objectid,
            st_geometrytype(g.geometry) = 'ST_PolyhedralSurface' as solid,
            g.geometry_properties as properties,
            (select json_agg(st_asgeojson(d.geom)::json order by d.path)
               from st_dump(g.geometry) d
              where st_geometrytype(d.geom) = 'ST_Polygon') as polygons
       from tree t
       join citydb.feature f on f.id = t.id
       left join citydb.geometry_data g on g.feature_id = t.id
        and st_geometrytype(g.geometry) in ('ST_PolyhedralSurface', 'ST_MultiPolygon', 'ST_Polygon')
      order by t.id, t.parent, t.property, g.id`,
    [objectid],
  );
  const nodes = new Map<
    string,
    { objectid: string; parent: string | null; property: string | null; geometries: NewGeometry[] }
  >();
  for (const row of rows) {
    let node = nodes.get(row.id);
    if (node === undefined) {
      node = { objectid: row.objectid, parent: row.parent, property: row.property, geometries: [] };
      nodes.set(row.id, node);
    }
    // A feature two others name (a room, by its building and its storey) is in the tree once.
    if (row.parent !== node.parent || row.property !== node.property) continue;
    if (row.polygons !== null) node.geometries.push(geometryOf(row, node.geometries.length));
  }
  const build = (id: string): GeometryTree => {
    const node = nodes.get(id);
    if (node === undefined) throw new Error(`Feature ${id} is not in its own tree`);
    return {
      objectid: node.objectid,
      geometries: node.geometries.map((geometry) => ({ geometry })),
      children: [...nodes]
        .filter(([, n]) => n.parent === id)
        .map(([child, n]) => ({
          ...(n.property === null ? {} : { property: n.property }),
          feature: build(child),
        })),
    };
  };
  const root = [...nodes].find(([, n]) => n.parent === null);
  return root === undefined ? undefined : build(root[0]);
}

/** One stored geometry, its polygons named by the ids 3DCityDB keeps (or by their index). */
function geometryOf(row: Row, index: number): NewGeometry {
  const objectid = row.properties?.objectId ?? `${row.objectid}-geometry-${index + 1}`;
  const children = row.properties?.children ?? [];
  const named = new Map(
    children.flatMap((c) =>
      c.geometryIndex === undefined || c.objectId === undefined
        ? []
        : [[c.geometryIndex, c.objectId] as const],
    ),
  );
  const polygons: NewPolygon[] = (row.polygons ?? []).map((p, i) => {
    const [exterior = [], ...interiors] = p.coordinates as [number, number, number][][];
    return { objectid: named.get(i) ?? `${objectid}-${i + 1}`, exterior, interiors };
  });
  if (row.solid !== true) return { type: "MultiSurface", objectid, polygons };
  // A solid's first child without an index is its shell.
  const shell = children.find((c) => c.geometryIndex === undefined)?.objectId;
  return { type: "Solid", objectid, shellObjectid: shell ?? `${objectid}-shell`, polygons };
}
