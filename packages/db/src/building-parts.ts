/** Read the LoD2 shells used by the building-parts tool and apply its changes on copies. */

import { isDeepStrictEqual } from "node:util";
import {
  type AddBuildingPartsParams,
  constructionParts,
  featureObjectids,
  type NewFeature,
  type NewPolygon,
} from "@epsq/core";
import {
  BUILDING_BOUNDARY_PROPERTY,
  type BuildingPartsSnapshot,
  type BuildingPartsSource,
  extendBuilding,
  PART_SOLID_PROPERTY,
  PART_SURFACE_PROPERTY,
  partProblem,
} from "@epsq/geometry";
import type { Registry } from "@epsq/schema";
import { type CreatedFeature, type CreationError, insertChild, type Provenance } from "./create.ts";
import { CURRENT, DISPLAY_NAME } from "./features.ts";
import { idsByName } from "./ids.ts";
import type { Queryable } from "./queryable.ts";

// The curve describes where the original LoD 2 volume meets the terrain (OGC 20-010 §6.4.6).
const TERRAIN_INTERSECTION_CURVE = "core:lod2TerrainIntersectionCurve";
const ENVELOPE_GEOMETRIES = [PART_SOLID_PROPERTY, TERRAIN_INTERSECTION_CURVE];

interface PartRow {
  readonly id: string;
  readonly objectid: string;
  readonly name: string | null;
  readonly owner: string | null;
  readonly className: string;
  readonly property: string | null;
  readonly representations: readonly string[];
  readonly solid: boolean;
  readonly protected: boolean;
  readonly textured: boolean;
  readonly incompatible: readonly string[];
  readonly rings: Omit<NewPolygon, "objectid">[];
}

/**
 * A construction and its parts' current classified shells, in one database snapshot; the
 * registry says which parts its class contains (ADR-0027).
 */
export async function buildingPartsSource(
  db: Queryable,
  registry: Registry,
  version: number,
): Promise<BuildingPartsSource> {
  const refuse = (problem: string, properties: readonly string[] = []): BuildingPartsSource => ({
    ok: false,
    problem,
    ...(properties.length === 0 ? {} : { properties }),
  });
  const { rows: classes } = await db.query<{ className: string }>(
    `select n.alias || ':' || c.classname as "className"
       from citydb.feature f join citydb.objectclass c on c.id = f.objectclass_id
       join citydb.namespace n on n.id = c.namespace_id
      where f.id = $1 and ${CURRENT}`,
    [version],
  );
  const className = classes[0]?.className;
  const relation = className === undefined ? undefined : constructionParts(registry, className);
  const notCurrent =
    "Parts can be added to the current version of a construction that has parts of its own kind, such as a building, a bridge or a tunnel.";
  if (relation === undefined) return refuse(notCurrent);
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
            array(select distinct pn.alias || ':' || p.name
                    from citydb.property p join citydb.namespace pn on pn.id = p.namespace_id
                   where p.feature_id = f.id
                     and (p.val_geometry_id is not null or p.val_implicitgeom_id is not null)
                   order by 1) as representations,
            exists (select 1 from citydb.property p join citydb.namespace pn on pn.id = p.namespace_id
                     where p.feature_id = f.id and pn.alias || ':' || p.name = $4) as solid,
            exists (select 1 from citydb.geometry_data g join citydb.surface_data_mapping m
                     on m.geometry_data_id = g.id where g.feature_id = f.id) as textured,
            array(select distinct pn.alias || ':' || p.name
                    from citydb.property p join citydb.namespace pn on pn.id = p.namespace_id
                   where p.feature_id = f.id and (p.val_implicitgeom_id is not null or
                     (p.val_geometry_id is not null and
                       (p.parent_id is not null or pn.alias || ':' || p.name <> all($6::text[]))))
                   order by 1) as incompatible,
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
      relation.property,
      BUILDING_BOUNDARY_PROPERTY,
      PART_SOLID_PROPERTY,
      PART_SURFACE_PROPERTY,
      ENVELOPE_GEOMETRIES,
    ],
  );
  const root = rows.find((r) => r.owner === null);
  // A commit can end the version between the two reads.
  if (root === undefined) return refuse(notCurrent);
  const parts = rows.filter((r) => r.owner === root.id && r.property === relation.property);
  const main = parts.length === 0;
  if (main && root.incompatible.length > 0)
    return refuse(
      "Adding the first part moves the existing LoD 2 envelope into a part. This tool cannot carry its additional geometry into that edit.",
      root.incompatible,
    );
  const parentBoundary = rows.some(
    (r) => r.owner === root.id && r.property === BUILDING_BOUNDARY_PROPERTY,
  );
  if (!main && (root.representations.length > 0 || parentBoundary)) {
    return refuse(
      "It already has parts and geometry of its own. The tool would need to update the parent geometry to extend it.",
      parentBoundary ? [...root.representations, BUILDING_BOUNDARY_PROPERTY] : root.representations,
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
      return refuse(
        main
          ? "It needs complete LoD 2 boundary surfaces before adding parts."
          : `Part ${owner.objectid} needs complete LoD 2 boundary surfaces before more parts can be added.`,
      );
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
    const feature: NewFeature = {
      objectid: owner.objectid,
      className: main ? relation.part : owner.className,
      geometries: owner.solid
        ? [
            {
              property: PART_SOLID_PROPERTY,
              lod: "2",
              geometry: {
                type: "Solid",
                objectid: `${owner.objectid}-authoring-solid`,
                shellObjectid: `${owner.objectid}-authoring-shell`,
                polygons: children.flatMap((c) => c.feature.geometries[0]?.geometry.polygons ?? []),
              },
            },
          ]
        : [],
      children,
    };
    // Refused here, before anything is drawn, rather than when the new part is assembled.
    const refusal = partProblem(feature);
    if (refusal !== undefined) {
      const { problem, remedy } = refusal;
      return {
        ...refuse(
          main
            ? `It cannot become its first part. ${problem}`
            : `Part ${owner.name ?? owner.objectid}: ${problem}`,
        ),
        ...(remedy === undefined ? {} : { remedy }),
      };
    }
    members.push({
      ...(owner.name == null ? {} : { name: owner.name }),
      feature,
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
  return {
    ok: true,
    snapshot: { objectid: root.objectid, relation, version, members, main },
    movesTerrainIntersectionCurve:
      main && root.representations.includes(TERRAIN_INTERSECTION_CURVE),
  };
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
      problem: "The parts do not match the recorded geometry. Open the tool again.",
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

/** Move the copied envelope, including its terrain intersection curve, to the first part. */
export async function moveBuildingEnvelope(
  tx: Queryable,
  registry: Registry,
  root: string,
  plan: BuildingPartsPlan & { readonly main: NonNullable<BuildingPartsPlan["main"]> },
  provenance: Provenance,
  created: CreatedFeature[],
) {
  const ids = await idsByName(tx);
  const whole = plan.tree.className;
  await insertChild(tx, registry, ids, root, whole, plan.main, provenance, created);
  const part = created.at(-1)?.id;
  if (part === undefined) throw new Error("Building part insert returned no id");
  await tx.query(
    `with recursive selected (id) as (
       select p.id from citydb.property p join citydb.namespace n on n.id = p.namespace_id
        where p.feature_id = $1 and p.parent_id is null
          and (n.alias || ':' || p.name = $3 or
               (p.val_geometry_id is not null and n.alias || ':' || p.name = any($4::text[])))
       union all
       select p.id from selected s join citydb.property p on p.parent_id = s.id
     ), moved as (
       update citydb.property set feature_id = $2 where id in (select id from selected)
       returning val_geometry_id
     )
     update citydb.geometry_data set feature_id = $2
      where feature_id = $1 and id in (select val_geometry_id from moved)`,
    [root, part, BUILDING_BOUNDARY_PROPERTY, ENVELOPE_GEOMETRIES],
  );
  return part;
}

/** How each building-parts extension applies to its construction, or why it cannot. */
export async function planBuildingParts(
  tx: Queryable,
  args: {
    readonly registry: Registry;
    readonly input: {
      readonly buildingParts?: readonly AddBuildingPartsParams[];
      readonly merges: readonly { readonly merged: readonly string[] }[];
      readonly edits: ReadonlyMap<string, unknown>;
    };
    /** The current version of each feature the commit changes. */
    readonly targets: readonly { readonly id: string; readonly objectid: string }[];
    /** Every new tree the commit applies as a reshape. */
    readonly reshapes: readonly NewFeature[];
  },
): Promise<
  | { readonly ok: true; readonly plans: BuildingPartsPlan[] }
  | { readonly ok: false; readonly error: CreationError | { readonly code: "changed-meanwhile" } }
> {
  const { registry, input, targets, reshapes } = args;
  const plans: BuildingPartsPlan[] = [];
  for (const extension of input.buildingParts ?? []) {
    const objectid = extension.feature.objectid;
    const target = targets.find((t) => t.objectid === objectid);
    if (target?.id !== String(extension.baseVersion))
      return { ok: false, error: { code: "changed-meanwhile" } };
    const source = await buildingPartsSource(tx, registry, extension.baseVersion);
    if (!source.ok) return failed({ code: "invalid-creation", objectid, message: source.problem });
    const related = new Set([
      objectid,
      ...source.snapshot.members.flatMap((m) => featureObjectids(m.feature)),
    ]);
    if (
      reshapes.some((r) => related.has(r.objectid)) ||
      input.merges.some((m) => m.merged.some((id) => related.has(id)))
    ) {
      return failed({
        code: "invalid-creation",
        objectid,
        message: "Finish the other shape edits to this feature before adding parts.",
      });
    }
    const prepared = buildingPartsPlan(source.snapshot, extension);
    if (!prepared.ok)
      return failed({ code: "invalid-creation", objectid, message: prepared.problem });
    const editedWall = prepared.plan.ended.find((id) => input.edits.has(id));
    if (editedWall !== undefined)
      return failed({
        code: "invalid-creation",
        objectid: editedWall,
        message: `The virtual division replaces ${editedWall}, which also has attribute edits in this change set.`,
      });
    plans.push(prepared.plan);
  }
  return { ok: true, plans };
}

const failed = (error: CreationError) => ({ ok: false as const, error });
