# ADR-0012: Create features as a feature tree, stored the way citydb-tool stores imports

- Status: Proposed (2026-12-03, written during autonomous work; awaiting maintainer review)
- Date: 2026-12-03

## Context

M2 lets people create buildings (roadmap). Until now Gromatica only modified features
(ADR-0010). Creating one raises three questions:

1. **What the journal records.** ADR-0004 makes every mutation a replayable domain
   operation. A footprint plus "gable roof, 7 m eaves" is what the person chose, but the
   surfaces derived from it depend on the geometry kernel's version; replaying parameters
   after a kernel change would yield different geometry than was validated.
2. **How the rows look.** Exporters, citydb-tool first, must read a Gromatica-created feature
   exactly like an imported one. Read on the dev database (a Bavarian LoD2 building imported
   by citydb-tool 1.4.1) and in the 3DCityDB v5 geometry module documentation
   (<https://docs.3dcitydb.org/1.1/3dcitydb/geometry-module/>):
   - one FEATURE row per feature: the Building and each WallSurface, RoofSurface and
     GroundSurface it _contains_; a `boundary` PROPERTY on the Building per surface, with
     `val_feature_id` and `val_relation_type = 1`;
   - each surface has a `lod2MultiSurface` PROPERTY (`val_lod = '2'`) pointing to a
     GEOMETRY_DATA row: `MULTIPOLYGON Z`, `feature_id` = the surface, and
     `geometry_properties` `{"type": 8, "objectId", "children": [{"type": 5, "objectId",
     "geometryIndex"}]}`;
   - the Building has a `lod2Solid` PROPERTY pointing to a GEOMETRY_DATA row:
     `POLYHEDRALSURFACE Z` with every polygon of the shell, `feature_id` = the Building, and
     `{"type": 9, "objectId", "children": [{"type": 6, "objectId"}, {"type": 5, "parent": 0,
     "objectId", "geometryIndex"}…]}` (Solid → one CompositeSurface shell → Polygons);
   - the shell's polygons are **copies** of the surfaces' polygons with the **same polygon
     `objectId`**. On export citydb-tool turns the shared ids back into `xlink:href`s from
     the solid to the surfaces' polygons (verified for ADR-0010);
   - `envelope` is a `POLYGON Z` through the bounding box corners (min x, min y, min z) →
     (max x, min y, min z) → (max x, max y, max z) → (min x, max y, max z).
     CityGML 3.0 defines the classes and properties (OGC 20-010, Building module, and Core
     module for spaces, boundaries and LoD geometry); the mapping above is how 3DCityDB v5
     stores them.
3. **Where class names come from.** ADR-0002 forbids hard-coded CityGML classes outside
   geometry tools. A building tool must name `bldg:Building`, `con:RoofSurface`,
   `core:lod2Solid`, … somewhere.

## Decision

- A new domain operation, **`create-feature`**, records the **result**: a feature tree
  with every class, property name, objectid and coordinate spelled out. Optional
  `generator` parameters (tool name, version, inputs such as footprint and roof type) are
  kept for provenance only; they are never re-run. The editor may read them to open the
  tool again on a feature of the draft (Reshape); what the person then adds is a new
  `create-feature` with the same objectid, which replaces the earlier one. **`revert-creation`**
  drops a creation from a draft, like `revert-property` drops an edit, and the property edits
  made on it with it.
- The tree (`NewFeature`, declared in `@gromatica/geometry` so tools can build it) is generic: a
  feature has `objectid`, `className`, `geometries` (property name,
  LoD, and either a MultiSurface of polygons or a Solid whose shell lists polygons) and
  `children` (property name and a contained feature). Nothing in `@gromatica/core` or
  `@gromatica/db` names a CityGML class: the class and property names come from the geometry
  tool that built the tree (`@gromatica/geometry`, M2.2) and are checked against the registry
  when committing (class exists; each property is declared for the class, with the
  registry's namespace and data type).
- Polygons carry their own `objectid`. A Solid's shell polygon that repeats a boundary
  surface's polygon uses the same objectid and the same coordinates, as citydb-tool stores it.
- Committing (extends ADR-0010, same transaction): created trees are inserted **after**
  existing features are copied, with the change set's provenance columns, `creation_date` =
  commit time, and one `groma.feature_change` row of kind `create` per feature. Attribute
  edits (`set-property`) on a created feature in the same change set are applied to its
  new rows. An objectid that is already current fails the commit (`objectid-taken`).
- Geometry validity (planarity, closed shell, orientation) is checked by validation rules
  (M2.3) before commit, not by the writer.

## Consequences

- Created features export with citydb-tool like imported ones. `packages/db/src/create.db.test.ts`
  checks the rows; on 2026-12-03 a box building committed through the API
  (`groma-m21-check` in the dev database) was exported with citydb-tool 1.4.1 to CityGML 3.0:
  one `bldg:Building` with a `gml:Solid` whose six polygons are `xlink:href`s to the polygons
  of its Ground, Roof and four WallSurfaces, as for imported buildings.
- The journal is larger (coordinates instead of a few parameters) but replay is exact.
- Adding a class to authoring is work in the geometry tool only.
- Created features have no appearance yet; textures come with the Blender bridge (ADR-0008).
- Implicit geometries, LoD 0–1 multi-curves and BuildingParts are representable by the tree
  but not produced by any tool yet.
