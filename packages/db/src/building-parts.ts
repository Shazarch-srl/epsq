/** Read the LoD2 shells used by the building-parts tool and apply its changes on copies. */

import { isDeepStrictEqual } from "node:util";
import {
  type AddBuildingPartsParams,
  featureObjectids,
  type NewFeature,
  type NewPolygon,
} from "@epsq/core";
import {
  BUILDING_BOUNDARY_PROPERTY,
  BUILDING_CLASS,
  BUILDING_PART_CLASS,
  BUILDING_PART_PROPERTY,
  type BuildingPartsSnapshot,
  type BuildingPartsSource,
  extendBuilding,
  PART_SOLID_PROPERTY,
  PART_SURFACE_PROPERTY,
} from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import { type CreatedFeature, insertChild, type Provenance } from "./create.ts";
import { CURRENT, DISPLAY_NAME } from "./features.ts";
import { idsByName } from "./ids.ts";
import type { Queryable } from "./queryable.ts";

interface PartRow {
  readonly id: string;
  readonly objectid: string;
  readonly name: string | null;
  readonly owner: string | null;
  readonly className: string;
  readonly property: string | null;
  readonly spatial: boolean;
  readonly solid: boolean;
  readonly protected: boolean;
  readonly textured: boolean;
  readonly incompatible: boolean;
  readonly rings: Omit<NewPolygon, "objectid">[];
}

/** A building and its parts' current classified shells, in one database snapshot. */
export async function buildingPartsSource(
  db: Queryable,
  version: number,
): Promise<BuildingPartsSource> {
  const { rows } = await db.query<PartRow>(
    `with recursive tree (id, owner, property, depth) as (
       select $1::bigint, null::bigint, null::text, 0
       union all
       select p.val_feature_id, t.id, n.alias || ':' || p.name, t.depth + 1
         from tree t join citydb.property p on p.feature_id = t.id
         join citydb.namespace n on n.id = p.namespace_id
        where p.val_relation_type = 1 and p.parent_id is null
          and ((t.depth = 0 and n.alias || ':' || p.name in ($2, $3))
               or (t.depth = 1 and t.property = $2 and n.alias || ':' || p.name = $3)))
     select f.id::text, f.objectid, t.owner::text, t.property, n.alias || ':' || c.classname as "className",
            case when t.depth = 0 or t.property = $2 then ${DISPLAY_NAME} end as name,
            exists (select 1 from citydb.property p where p.feature_id = f.id
                     and (p.val_geometry_id is not null or p.val_implicitgeom_id is not null)) as spatial,
            exists (select 1 from citydb.property p join citydb.namespace pn on pn.id = p.namespace_id
                     where p.feature_id = f.id and pn.alias || ':' || p.name = $4) as solid,
            exists (select 1 from citydb.geometry_data g join citydb.surface_data_mapping m
                     on m.geometry_data_id = g.id where g.feature_id = f.id) as textured,
            exists (select 1 from citydb.property p join citydb.namespace pn on pn.id = p.namespace_id
                     where p.feature_id = f.id and (p.val_implicitgeom_id is not null or
                      (p.val_geometry_id is not null and pn.alias || ':' || p.name <> $4))) as incompatible,
            (exists (select 1 from citydb.property p join citydb.namespace pn on pn.id = p.namespace_id
                      where p.feature_id = f.id and pn.alias || ':' || p.name <> $5)
              or exists (select 1 from citydb.property r where r.val_feature_id = f.id and r.val_relation_type = 0)
            ) as protected,
            coalesce((
              select jsonb_agg(jsonb_build_object(
                'exterior', (select jsonb_agg(jsonb_build_array(st_x(d.geom), st_y(d.geom), st_z(d.geom)) order by d.path)
                               from st_dumppoints(st_exteriorring(poly.geom)) d),
                'interiors', (select coalesce(jsonb_agg((
                    select jsonb_agg(jsonb_build_array(st_x(d.geom), st_y(d.geom), st_z(d.geom)) order by d.path)
                      from st_dumppoints(st_interiorringn(poly.geom, j)) d) order by j), '[]'::jsonb)
                    from generate_series(1, st_numinteriorrings(poly.geom)) j)
              ) order by p.id, poly.path)
                from citydb.property p join citydb.namespace pn on pn.id = p.namespace_id
                join citydb.geometry_data g on g.id = p.val_geometry_id, st_dump(g.geometry) poly
               where p.feature_id = f.id and (pn.alias || ':' || p.name = $5 or
                      (pn.alias || ':' || p.name = $4 and st_geometrytype(g.geometry) = 'ST_PolyhedralSurface'))
                 and st_geometrytype(poly.geom) = 'ST_Polygon'), '[]'::jsonb) as rings
       from tree t join citydb.feature f on f.id = t.id
       join citydb.objectclass c on c.id = f.objectclass_id
       join citydb.namespace n on n.id = c.namespace_id
      where ${CURRENT}
      order by f.id`,
    [
      version,
      BUILDING_PART_PROPERTY,
      BUILDING_BOUNDARY_PROPERTY,
      PART_SOLID_PROPERTY,
      PART_SURFACE_PROPERTY,
    ],
  );
  const root = rows.find((r) => r.owner === null);
  const refuse = (problem: string): BuildingPartsSource => ({ ok: false, problem });
  if (root?.className !== BUILDING_CLASS) return refuse("Choose a current building to add parts.");
  const parts = rows.filter((r) => r.owner === root.id && r.property === BUILDING_PART_PROPERTY);
  const main = parts.length === 0;
  if (main && root.incompatible)
    return refuse(
      "Review the building’s other representations before turning its LoD 2 shell into a part.",
    );
  if (
    !main &&
    (root.spatial ||
      rows.some((r) => r.owner === root.id && r.property === BUILDING_BOUNDARY_PROPERTY))
  ) {
    return refuse(
      "This building has both its own envelope geometry and parts. Review the parent geometry before extending it.",
    );
  }
  const members: BuildingPartsSnapshot["members"][number][] = [];
  for (const owner of main ? [root] : parts) {
    const surfaces = rows.filter(
      (r) => r.owner === owner.id && r.property === BUILDING_BOUNDARY_PROPERTY,
    );
    if (
      surfaces.length === 0 ||
      surfaces.some(
        (r) =>
          r.rings.length === 0 ||
          r.rings.some((p) =>
            [p.exterior, ...(p.interiors ?? [])].some((ring) =>
              ring.some((point) => !point.every(Number.isFinite)),
            ),
          ),
      )
    ) {
      return refuse("The building needs complete LoD 2 boundary surfaces before adding parts.");
    }
    const children = surfaces.map((r) => ({
      property: BUILDING_BOUNDARY_PROPERTY,
      feature: {
        objectid: r.objectid,
        className: r.className,
        geometries: [
          {
            property: PART_SURFACE_PROPERTY,
            lod: "2",
            geometry: {
              type: "MultiSurface" as const,
              objectid: `${r.objectid}-authoring-ms`,
              polygons: r.rings.map((p, i) => ({
                ...p,
                objectid: `${r.objectid}-authoring-poly-${i}`,
              })),
            },
          },
        ],
        children: [],
      },
    }));
    members.push({
      ...(owner.name == null ? {} : { name: owner.name }),
      feature: {
        objectid: owner.objectid,
        className: main ? BUILDING_PART_CLASS : owner.className,
        geometries: owner.solid
          ? [
              {
                property: PART_SOLID_PROPERTY,
                lod: "2",
                geometry: {
                  type: "Solid",
                  objectid: `${owner.objectid}-authoring-solid`,
                  shellObjectid: `${owner.objectid}-authoring-shell`,
                  polygons: children.flatMap(
                    (c) => c.feature.geometries[0]?.geometry.polygons ?? [],
                  ),
                },
              },
            ]
          : [],
        children,
      },
      protectedFaces: surfaces.filter((f) => f.protected || f.textured).map((f) => f.objectid),
      protectedSolid:
        owner.textured ||
        (owner.solid &&
          !sameFaces(
            owner.rings,
            surfaces.flatMap((s) => s.rings),
          )),
    });
  }
  return { ok: true, snapshot: { objectid: root.objectid, version, members, main } };
}

/** An existing solid must agree with the thematic shell before the tool can rebuild it. */
function sameFaces(
  solid: readonly Omit<NewPolygon, "objectid">[],
  thematic: readonly Omit<NewPolygon, "objectid">[],
) {
  const shape = (faces: readonly Omit<NewPolygon, "objectid">[]) =>
    faces
      .map((p) => {
        const ring = (r: NewPolygon["exterior"]) =>
          r
            .slice(0, -1)
            .map((v) => v.join(","))
            .sort()
            .join(";");
        return JSON.stringify([ring(p.exterior), ...(p.interiors ?? []).map(ring).sort()]);
      })
      .sort();
  return solid.length === thematic.length && isDeepStrictEqual(shape(solid), shape(thematic));
}

export interface BuildingPartsPlan {
  readonly tree: NewFeature;
  readonly main?: NewFeature["children"][number];
  readonly ended: readonly string[];
}

/** Recheck the recorded construction against its observed version and obtain the sparse patch. */
export function buildingPartsPlan(snapshot: BuildingPartsSnapshot, params: AddBuildingPartsParams) {
  const made = extendBuilding(snapshot, params.parts, params.virtual);
  if (!made.ok) return made;
  if (!isDeepStrictEqual(made.feature, params.feature)) {
    return {
      ok: false as const,
      problem: "The parts do not match the recorded building geometry. Open the tool again.",
    };
  }
  const memberById = new Map(
    snapshot.members.map((m, i) => [
      snapshot.main ? made.feature.children[i]?.feature.objectid : m.feature.objectid,
      m.feature,
    ]),
  );
  const patch = (before: NewFeature, after: NewFeature): NewFeature => ({
    ...after,
    geometries: isDeepStrictEqual(before.geometries, after.geometries) ? [] : after.geometries,
    children: isDeepStrictEqual(before.children, after.children)
      ? []
      : after.children.map((c) => {
          const was = before.children.find((a) => a.feature.objectid === c.feature.objectid);
          return was === undefined ? c : { ...c, feature: patch(was.feature, c.feature) };
        }),
  });
  const children = made.feature.children.map((child) => {
    const old = memberById.get(child.feature.objectid);
    return old === undefined ? child : { ...child, feature: patch(old, child.feature) };
  });
  const original = snapshot.main ? children[0] : undefined;
  const main =
    original === undefined
      ? undefined
      : {
          ...original,
          feature: { ...original.feature, geometries: [], children: [] },
        };
  const continuing = new Set(featureObjectids(made.feature));
  const ended = snapshot.members
    .flatMap((m) => m.feature.children.flatMap((c) => featureObjectids(c.feature)))
    .filter((id) => !continuing.has(id));
  const plan: BuildingPartsPlan = {
    tree: { ...made.feature, children },
    ended,
    ...(main === undefined ? {} : { main }),
  };
  return { ok: true as const, plan };
}

/** Give the first part ownership of the copied building's existing envelope and boundaries. */
export async function moveBuildingEnvelope(
  tx: Queryable,
  registry: Registry,
  root: string,
  main: NonNullable<BuildingPartsPlan["main"]>,
  provenance: Provenance,
  created: CreatedFeature[],
) {
  const ids = await idsByName(tx);
  await insertChild(tx, registry, ids, root, BUILDING_CLASS, main, provenance, created);
  const part = created.at(-1)?.id;
  if (part === undefined) throw new Error("Building part insert returned no id");
  await tx.query(
    `with recursive selected (id) as (
       select p.id from citydb.property p join citydb.namespace n on n.id = p.namespace_id
        where p.feature_id = $1 and p.parent_id is null
          and (n.alias || ':' || p.name = $3 or p.val_geometry_id is not null)
       union all
       select p.id from selected s join citydb.property p on p.parent_id = s.id
     ), moved as (
       update citydb.property set feature_id = $2 where id in (select id from selected)
       returning val_geometry_id
     )
     update citydb.geometry_data set feature_id = $2
      where feature_id = $1 and id in (select val_geometry_id from moved)`,
    [root, part, BUILDING_BOUNDARY_PROPERTY],
  );
  return part;
}
