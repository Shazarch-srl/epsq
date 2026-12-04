# Roadmap

Each milestone ends with something a real user can do. Exit criteria are checked, not hoped.

## M0 — Foundations

Status: in progress. Done — Docker stack, ledger migration, registry from the live metadata
(fixture committed), read-only browse (model tree by class, registry-driven inspector,
provenance), renderer chosen by spike (ADR-0009 accepted: three.js + 3DTilesRendererJS),
ADR-0003 verified with citydb-tool and pg2b3dm and accepted, codelist values resolved
through the code space, viewport in the editor (area loading around the selection and the
camera, selection synced with tree and inspector, optional tiles context hiding the editable
features). Exit check on real data, 2026-12-03: a Berlin LoD2 tile (`LoD2_392_5819`,
CityGML 1.0 AdV profile, 763 buildings, 962 building parts) imported with citydb-tool 1.4.1
in 4 s and browsed with no class-specific code, alongside 5,000 Bavarian LoD2 buildings. Open
— codelist values: neither dataset gives a `codeSpace`, and their codes are AdV codes (e.g.
`31001_1010`) that the registered SIG3D codelists do not define, so none resolve. How to
resolve codes without a code space is planned for M2 (see `architecture/schema-registry.md`,
"Code spaces"); codes in a registered code space resolve, as the codelist tests show.

- Local 3DCityDB v5 via Docker; `groma` ledger migration applied.
- Schema registry loaded from OBJECTCLASS/DATATYPE/codelists; reference fixture committed.
- Read-only browse: load an area, model tree by class, inspector generated from the registry.
- Renderer spike → ADR-0009 decided. ADR-0003 verified with citydb-tool and a 3D Tiles tiler.

Exit: open a real CityGML 3.0 dataset imported with citydb-tool and inspect any feature's
properties, including codelist values, with no class-specific UI code.

## M1 — Trustworthy attribute editing

Status: in progress. Done — change sets with intent and sources, operation journal, commit by
copying the feature tree (ADR-0010) with identity from a proxy header (ADR-0011), forms
generated from the registry with codelist pickers, bulk edit on a query, findings with
waivers (except those guarding invariants), feature history. Exit check passed on the dev
data: 500 buildings committed in one change set in about 1.5 s, each value traced to person,
intent and source (`apps/server/src/m1-exit.db.test.ts`). Open — units beyond `uom` text, ADE
classes in forms (none in the dev database yet).

- Change sets with intent and sources; operation journal; commit by termination.
- Schema-driven forms (all classes, ADEs registered in the DB), codelists, units.
- Bulk edit on a selection from a query.
- Findings panel; semantic and provenance rules; waivers with reason.
- Feature history view.

Exit: a maintainer updates attributes on 500 buildings in one change set, commits it, and can
show who/why/source for each value afterwards.

## M2 — Building authoring (LoD1/LoD2)

Status: exit check passed on the dev data (2026-12-04): a terrace block of 20 LoD 2
buildings (flat, shed, gable and hip roofs, one L-shaped) made with the building tool from
footprints, given a function and a roof type, validated with zero findings under the example
profile and committed (`apps/server/src/m2-exit.db.test.ts`). The same block, committed
through the editor in the dev database (`groma-block-01` to `-20`), exports with
citydb-tool 1.4.1 to CityGML 3.0: 20 buildings, 20 ground, 39 roof and 82 wall surfaces,
each `lod2Solid` a closed shell of `xlink:href`s to its surfaces. Footprint import done
(2026-12-04): a GeoJSON file of polygons becomes LoD 1 buildings in a sourced draft, the
height from a property of the file or one value (`architecture/footprint-import.md`). Open —
BuildingParts, openings, split/merge; courtyards in imported footprints.

- Class-first tools: footprint (draw, snap, import), extrusion, parametric roofs (AdV roof
  types), BuildingParts, openings on walls, split/merge.
- Continuous geometry validation (val3dity-aligned codes).
- Completeness profiles (project-defined required properties per class), including which code
  list applies to codes without a code space; further code lists registered (e.g. AdV).

Exit: model a block of 20 LoD2 buildings from footprints with zero open errors.

Done so far: creating features in change sets (ADR-0012); val3dity-aligned ring, polygon and
shell rules; the building tool (footprint, flat/shed/gable/hip roof, LoD 1 or 2) and the
editor's "New building" flow: draw the footprint in the 3D view (snapping to building
corners, squaring a nearly rectangular outline), heights and roof with a live preview, then
validate and commit like any other change. Completeness profiles (ADR-0013): required
properties per class, the code list for codes without a code space, rules that block; shown
in the inspector, counted for the whole model in a Completeness tab with a bulk edit to fill
in what is missing; rule messages in plain language.

## M3 — LLM tools and Blender bridge

Status: exit check passed on the dev data (2026-12-04). A photogrammetry-like house (gabled,
overhanging eaves, ~3,000 jittered triangles, no bottom) built in Blender 5.0.1 and exported
with the add-on (`integrations/blender/scripts/make_test_package.py`) became a validated
draft in the dev database, sourced from the package (checksum, capture date, accuracy, the
.blend file's hash): `epsq-blender-house-01`, change set "Import the photogrammetry house
from Blender (M3 exit)", left uncommitted for review. `apps/server/src/imports.db.test.ts`
repeats it from the editor and through MCP `map_import`, and commits. Open — sending packages
from Blender straight to the server; objects other than buildings; a CSV/GeoJSON/CityJSON
`map_import` beyond footprints (GeoJSON footprints are imported from the editor and through
`map_import`, 2026-12-04).

Done: MCP at `/mcp` (ADR-0014) with `find`, `explain`, `propose`, `map_import`; models as
agents with the person's instruction recorded; the editor's command bar (⌘K) with Anthropic
and OpenAI-compatible adapters; import packages from the editor ("Import from Blender or GeoJSON…").

- `find`, `propose`, `map_import`, `explain` via MCP and in-app command bar.
- Blender add-on exporting import packages; import mapping to CityGML classes.

Exit: import a photogrammetry-derived Blender mesh as a classified, validated, sourced draft.

## M4 — Comprehensiveness

Status (2026-12-04): in progress. Done — conflicts between concurrent drafts reported before
commit (`concurrency.*` rules); PROV-JSON export of the ledger per change set or feature; the
area tool: an outline drawn on the ground becomes a flat `luse:LandUse`, `veg:PlantCover`,
`wtr:WaterBody`, `tran:Square` or `tran:Road` at the lowest LoD its class has in the
registry; point tools for trees (`veg:SolitaryVegetationObject`, with its sizes as
attributes), city furniture (`frn:CityFurniture`) and other objects
(`gen:GenericOccupiedSpace`), each an LoD 2 solid from presets; the CityGML 3.0 Versioning
export (ADR-0015): citydb-tool's `--validity=all` export with a Version per commit, a
transition per change set and an id of its own for every past version. Open — Relief, road
networks and linear features (walls, fences, hedges).

- Geometry tools for Transportation, Vegetation, WaterBody, Relief, CityFurniture, LandUse.
- CityGML 3.0 export including Versioning; PROV export of the ledger.
- Multi-user: concurrent drafts, conflict detection at commit.
