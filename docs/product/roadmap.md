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

- Local 3DCityDB v5 via Docker; `epsq` ledger migration applied.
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
BuildingParts, openings, split/merge. Courtyards (inner rings) are imported since
2026-12-04: the building tool walls them in under a flat roof.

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
in what is missing; rule messages in plain language. Code lists 3DCityDB does not ship are
registered from their GML dictionaries (`register-codelist`, 2026-12-07), as the Berlin case
does with AdV's function and roof type lists.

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

## First public release — for people who maintain existing models

Planned 2026-12-05. M0–M4 built an editor that creates and traces features; the first public
release is for GIS technicians and researchers who **maintain a city model that already
exists**. Working directly on the database is the reason to choose EPSq, so it comes first;
an onboarding case on a populated model lets a newcomer see that value in the first session.
Each priority ends with a proof that is checked, not hoped. Earlier milestones' open items are
folded in where they belong.

Before making the repository public, review its current files and Git history for material
that should not be published. Suggestions for that review:

- Check commit author and committer email addresses, and choose a public address for future
  commits. If needed, replace personal addresses throughout the history.
- Check the old `.env.dev` in the history and confirm that its development password was not
  reused elsewhere; remove the file from history if appropriate.
- Decide whether the preprint and its earlier versions are ready to publish; if not, keep
  `work/epsq-preprint/` out of Git and remove it from history.
- Review commit messages and older project names for internal information, along with other
  files, credentials, personal data and documents that may need to stay private. Preserve
  third-party licence notices and their required attributions.

If history needs rewriting, work on a separate copy, verify it before publishing and
coordinate with anyone who has a clone.

Current milestone: R10. R8 and R9 met their exits on the Berlin case (2026-12-10): the
tutorial puts a door and a window in the court's gable end, then lays the survey's photo on it
as a texture.
[Guided database setup](#choose-and-verify-a-database-connection) is planned, with its place in
the release schedule still open.

| #   | Capability                                        | Proof                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Open, read and query an existing 3DCityDB v5      | Connected to an institution's database with its own roles, a technician finds a building by area, class, attribute or identifier, explores its parts and surfaces and moves to a neighbourhood selection, with no intermediate files. Reading alone justifies installing EPSq.                                                                                                                                                                      |
| R2  | Onboarding on a real, reproducible case           | A small populated database, a later survey and a guided assignment, growing with the release from the first search to correction, approval and checking from another client. An outside technician completes it alone; the same case feeds the tutorial, contributors and the paper.                                                                                                                                                                |
| R3  | Create and correct with precise drawing tools     | Rotatable rectangles, guides, snaps to vertices and lines: draw a footprint aligned with the street front, and correct the roof of a building part keeping its identity, linked surfaces and adjacent parts. Split and merge are ordered by how often they are needed.                                                                                                                                                                              |
| R4  | Compare, review and trace every change            | Before approval and in the history: previous geometry or value, proposal, source, author and reason side by side; with two drafts on one height, the approver also sees the current version. Months later a colleague can tell which survey decided. Same path for Blender and LLM drafts.                                                                                                                                                          |
| R5  | Validate geometry, semantics and completeness     | Findings tell problems a change introduced from defects already there and from unmet local requirements, locate them on the feature, say how to fix them and run again. A local code list; an ADE registered in the database to test how the UI follows the metadata.                                                                                                                                                                               |
| R6  | DTM, imagery and GIS layers as working references | A DTM in a common format (GeoTIFF, ASCII Grid, XYZ) imported by dropping the file and shown under the model in a few clicks; heights read from it and buildings checked against the ground; orthophotos and GIS layers over the model with source, date and CRS (vertical too). One can tell whether an offset comes from the building, the terrain or the reference. Relief editing waits for a real case.                                         |
| R7  | Reuse by other tools and data exchange            | After an edit a second client reads the updated feature from the same database; CityGML export and re-import, including a modified part showing the right geometry in each past version; CityJSON as first users need it. Applied to every editing function as it lands.                                                                                                                                                                            |
| R8  | Windows and openings (LoD 3)                      | Pick the wall, place and size the opening with guides and snaps, check it against the facade, correct it later. Window, wall and their geometries stay consistent in the database and the export, also after moving the opening.                                                                                                                                                                                                                    |
| R9  | Textures and photos aligned to facades            | Place a photo on a surface by matching points, adjust it and keep its source; it matches the modelled windows and still looks right after an edit and an export. Reuses R3's guides, snaps and surface selection.                                                                                                                                                                                                                                   |
| R10 | LLM tools for search and verifiable proposals     | Natural-language queries and bulk proposals to review, e.g. buildings without a function, with values proposed only where a source supports them; the selection matches a reference query and every feature and source can be checked before approval.                                                                                                                                                                                              |
| R11 | Agreement with external validators and a real ADE | The case tile through val3dity and through EPSq's rules, codes compared and every difference explained (the fold tolerance first). Moved from R5 (2026-12-07): EPSq's rules already use val3dity's codes, so the comparison confirms them rather than adds a capability. A real ADE in the case, its data imported and its hook properties on existing classes, when a user brings one and 3DCityDB's tools support it; moved from R5 (2026-12-07). |

### R1 — Open, read and query an existing 3DCityDB v5

Status: exit check passed (2026-12-06). Done — 1: the server probes the role's
privileges at start (`packages/db/src/access.ts`) and runs read-only with the reason in the
editor and in MCP; versions show without the ledger; reader and editor grants documented
and tested. 2–3: `POST /features/find` and MCP `find` take class (with subclasses), text,
attribute conditions (`=`, `!=`, `contains`, number comparisons, `present`, `missing`, on a
property or a part of it) and a box or ring; `GET /features/attributes` lists what the data
holds; the model panel's filters combine them with "only in the area the 3D view shows" and
Select all. 4: the inspector's summary chips select a part's roofs or walls; several
features selected show their completeness under the profile (`POST /completeness` with
objectids) and are listed one click each. 5: with a million synthetic buildings over the
Berlin tile (`packages/db/src/scale.db.test.ts`), find answers in 1–150 ms, attributes in
about 0.5 s (from the first 10,000 features, said in the panel), a class list in 0.4 s and a
command-bar search in 0.1 s, against 0.75–9 s before: class ids instead of names, values
compared on 3DCityDB's indexed columns, a total counted up to 10,000 ("more than"), named
features listed from the name rows. Text matches an identifier only whole: part of one
would need a trigram index, which 3DCityDB does not have and ADR-0001 keeps us from adding.
Since 2026-12-08 a whole identifier also finds a building part or a surface, which seldom
has a name, unless a class filter asks for another class.

Exit check on the Berlin tile with the `epsq_reader` role: `DEBE01YYK000019h` found by
identifier; the buildings with function `31001_3015` (2, in 90 ms); the court block boxed with
the Select tool in the top view (3 buildings); a part of the court, its 3 roof surfaces
selected from the chip and lit in the view; the block's completeness ("Roof type · 1 of 3
missing"). Gaps found and closed: summary chips that did nothing, a selection inspector
without completeness or members and empty when read-only, names marked "code list unknown".

Later (2026-12-07): `find` over MCP compares a computed `volume` (m³) of each feature's
highest-LoD solids, so "parts over 10,000 m³" no longer needs a stored volume; the Find panel
does not offer it yet.

Groups (2026-12-07, ADR-0019): features selected together become a named CityGML
CityObjectGroup with the group tool (K) or `propose` `groups`; members are referenced by
objectid and kept on their current version: a commit that versions a member versions the
group too, as citydb-tool exports only references to current rows. Selecting a group with
other features and pressing K adds them to it or takes them out (`propose` `groupMembers`).

Open — a drawn area to find in (waits for R3's drawing tools); a `citydb` schema with another
name; model-wide counts read at start take seconds at a million features (completeness about
5 s, counts per class 0.4 s), not blocking the editor.

1. **Respect the database's permissions.** The server reads what the connecting role may do:
   with no write privilege on `citydb`, no `epsq` ledger, or a read-only transaction (a
   replica), it starts read-only and says why, instead of failing on the first write. The
   ledger is read when it is there (history, change sets); a database without it is still
   browsable. The editor shows read-only state and the reason. Deployment documents the roles
   to create for readers and editors.
2. **Find features by identifier, class, attribute and area** in one query: a whole objectid
   or identifier, or part of a name; a class with its subclasses; conditions on attributes, including
   generic attributes the registry does not define (offered from the values in the database);
   inside the current view or a drawn area. Total and a page of results; the same query in
   MCP `find`.
3. **A Find panel in the editor** where those filters combine; results frame in the 3D view;
   "Select all" turns them into the selection (a neighbourhood), on which bulk edit and the
   inspector already work.
4. **Explore parts and surfaces** from a found feature (selection across levels, R19); close
   the gaps the exit check finds.
5. **Load only what is needed** at scale: query plans checked on a large dataset (indexes
   3DCityDB provides; no full scans per keystroke). Open: a `citydb` schema other than
   `citydb` (3DCityDB v5 can hold several).

Exit: on the Berlin tile with a read-only role, find the buildings of one block by area, the
ones with a given function, and one by its identifier; open a part and its roof surfaces;
select the block and read its completeness, with no file prepared beforehand.

### R2 — Onboarding on a real, reproducible case

Status: steps 1–3 done (2026-12-06). `cases/berlin-mitte` holds Berlin's LoD 2 tile 392_5819
(real, open data, pinned by its SHA-256) and a survey of the Littenstraße court constructed
for training: a part's roof type, the court's storeys, and a new annex as a GeoJSON outline.
The case runs in its own copy of the dev stack (`pnpm case:load`, `case:up`, `case:check`).
Since 2026-12-07 `case:load` also registers AdV's function and roof type code lists, and the
case's profile names them, so the editor reads `31001_3015` as "Gericht" and checks the codes.
`docs/tutorial/berlin-mitte.md` guides the assignment: find by name and by attribute, edit a
part and a building, source the change from the survey, answer validation, import the annex,
commit, read the history and check with `psql`. `check.sql` says which steps are done;
`apps/server/src/case-berlin-mitte.db.test.ts` does the assignment through the API on every
`pnpm test:db`, so the case keeps working as EPSq changes. Where the case's stack runs
(`EPSQ_CASE`), the welcome and Getting started name the case and show its steps as the
check reads them; elsewhere they name none.

Done through the editor on a clean case stack, it found:

- a commit wrote the copied rows in hash order, so a part's height listed its references
  before its value and the inspector summarised it as "topOfConstruction ·
  lowestGroundPoint" instead of "29.219 m · measured" (the data was right); the copies now
  keep the original order (`packages/db/src/commit.ts`);
- the source list and the commit question ran past the Change set panel's edge;
- the footprint import did not give the building the file's name: it now names each
  building from its feature's `name` property;
- the example profile asks every building for a roof type, while Berlin, as AdV data in
  general, records it on the building parts: 174 buildings of the tile were "missing" it, and
  the court's correction raised a warning the trainee accepted with a reason. Now a building
  with parts is complete when every part has the property (OGC 20-010, Building module:
  `roofType` is a property of
  [`AbstractBuilding`](https://docs.ogc.org/is/20-010/20-010.html#AbstractBuilding-section),
  and a BuildingPart "would be considered a Building" outside its collection); a part that
  lacks it is reported on the part, and a part where the property has no sense is waived
  there, with its reason. "Some parts have it" does not count: it would hide omissions. The
  tile has no building missing a roof type; the court's correction validates clean.

1. **The case**: a populated database, a later survey and the case's own stack, reproducible
   from a clean checkout.
2. **The guided assignment** and its check, in the tutorial, the check script and the
   database test.
3. **The editor points to it**: Getting started and the welcome name the case where it is
   installed, without sending people of other projects to it.
4. **An outside technician completes it alone** on a clean stack, from the tutorial alone;
   what they stumble on becomes a fix or a change to the tutorial, recorded in
   `docs/ux/review.md`.
5. **The case grows with the release**: each priority adds its steps to the assignment and
   to `check.sql` — R3 a roof corrected with the drawing tools, R4 the comparison before
   approval, R5 a defect already in the data told from one introduced, R6 the DTM under the
   annex, R7 the court exported and read back, R8 a door and a window in a part's gable end,
   R9 the survey's photo of that wall laid on it as a texture.

Exit: someone who has not used EPSq completes the assignment from a clean stack with the
tutorial alone, and `pnpm case:check` reads "done" for every step.

### R3 — Create and correct with precise drawing tools

Status: steps 1–4 built (2026-12-06) and the exit met (2026-12-07): `check.sql` steps 7 and 8
say the annex is drawn with the building tool as a 12.0 × 6.0 m rectangle along the courtyard
facade, and the part's roof is a gable reshaped under its objectid. The case's database test
does both through the API; in the editor, two guides at typed distances and a typed rectangle
drew the annex within 4 mm of the survey's tape.
Step 4 follows ADR-0017: the roof tool (C, or the tool bar) reads the part's surfaces (`GET /features/:id/surfaces`), keeps the footprint and, by rule B, the ground, walls
and closures with their objectids, and records a `reshape-feature`; gable roofs now fit any
footprint whose ridge line crosses the outline twice, the ridge along the long side or, chosen
in the tool (and `ridgeAcross` over MCP), across it. Shed roofs also offer a turned axis.
Step 5, first case (2026-12-07): the split tool (S, or the tool bar) cuts the selected part
along a line drawn across its footprint, proposes the larger piece to keep the objectid,
takes a roof per piece and records one `split-feature`; the same tool splits a building
without parts into two buildings (case 2). Second case (2026-12-07): the merge tool (M, with
two or more parts, or buildings without parts, selected) joins footprints that share a stretch
of wall, proposes the largest to keep the objectid, takes the roof over the whole and records
one `merge-features`; the others end in it (cases 3 and 4). Over MCP, `propose` takes roof
corrections, splits and merges through the same kernel, and `explain` gives a part's footprint
to place a cut on (llm-tools.md). Real parts with footprint corners under 1 cm apart, which
the three tools refused, are read with those corners joined when the person chooses it
(ADR-0017 point 4; `joinCloseCorners` over MCP).
Surface classes (2026-12-09): Berlin's data models bridges and locks as buildings whose every
surface is a wall, so they have no ground for a part to stand on. A selected boundary surface
takes another class from the inspector ("Change its class", beside the class), ending
and becoming a new surface that takes its polygons (ADR-0017; `surfaceClasses` over MCP). The
classes are those of a building's outer shell: ground, wall, interior wall (shared with an
adjoining building, on evidence only), roof, outer floor, outer ceiling and closure. A
building without ground says whether a level base could take the class ("Select its base")
or whether its underside slopes, as the Michaelbrücke's does; Alt+click reaches surfaces out of
sight, the selection is outlined, dashed where hidden, and the full list of surfaces says how
each faces and how high it is. The same tool gives a whole construction the class of another
(2026-12-09, ADR-0028): the Michaelbrücke can become a bridge, keeping its surfaces, and a
new feature with a new objectid takes its place, derived from it in the ledger.
The building tool already snaps a drawn corner to the corners of shown buildings and
to the first corner, keeps right angles with Shift, takes a typed length for the next edge and reshapes what it made until commit; imports and footprints from GeoJSON
are classified and valid from the start (ADR-0006).

1. **Snaps to lines, aligned with the street front**: a corner also snaps to the facades of
   shown buildings, seen from above, and with Shift the first edge runs along the facade
   nearest the first corner instead of east–west or north–south.
2. **A rotatable rectangle**: two corners give a side, snapped and aligned as above, the
   pointer or a typed depth the other. X (or Rectangle in the inspector) turns it on before
   the third corner; the rectangle finishes the outline.
3. **Guides**: lines through an edge, or parallel to it at a typed distance ("3 m behind the
   street front"), that drawing snaps to, shown until the tool ends. P adds one along the
   facade or drawn edge at the pointer, a typed length first sets the distance; corners snap
   to where guides cross each other or a facade, then onto a guide.
4. **Correct an existing part's roof** keeping its identity: the part keeps its objectid and,
   where a surface still corresponds, so do its surfaces; parts it touches stay adjacent.
   Settled by ADR-0017: the tool declares which surfaces continue; the roof tool keeps what
   stands on the footprint (rule B), and a later face-by-face roof tool can keep a face.
5. **Split and merge**, ordered by how often maintenance needs them. Settled by ADR-0018: the
   person picks which piece continues (the larger by default); the others inherit the
   attributes but not the external references. Splitting and merging are built.

Exit: in the Berlin case, the annex drawn as a rectangle along the courtyard facade with
typed lengths, and the roof of DEBE3DHRvSUoxIfN corrected keeping its objectid, both in
`check.sql`.

### R4 — Compare, review and trace every change

Status: steps 1–5 built and the exit met on the Berlin case (2026-12-07). The Change set panel reads
`GET /change-sets/:id/comparison`: for each existing feature the change set changes, the
values of each property it sets as they were when it was opened, the proposal and, when
another commit changed the feature since, the values now with that commit's intent,
committer and date ("Now Satteldach 3100, from a later commit: yours replaces it"). The
History section lists under each version what it changed from the one before ("Roof type:
Sonstiges 9999 → Satteldach 3100"), its sources with kind and capture date, and who proposed
it when not only the committer: a model with the person it worked for and their words.
Values are compared as the inspector reads them (`changedProperties` in `@epsq/core`;
`architecture/data-reliability.md`, "Before and after"). Checked on the Berlin case with two
drafts on one part's roof type, the first committed, and a model's proposal over MCP. In the
3D view, "Show the shape before the change" (Y) outlines what a draft's roof correction,
split or merge replaces, and an earlier version opened from the history is outlined over the
current shape (`GET /meshes?version=`); checked on the court's roof correction, committed,
in light and dark. The Berlin case opens a colleague's draft at load (`cases/berlin-mitte/
draft.json`): 4 storeys for the court from an older register. The trainee's own change set
warns about it; once the survey's 5 is committed, the colleague's draft reads "none → 4, now
5 from a later commit" with its proposer and source, and the trainee discards it (step 9 of
`check.sql`, and the case's database test).

1. **Values before and after in the review**: when opened, proposed and, if changed since,
   now, with the commit that changed them.
2. **What each version changed, in the history**, with its sources, committer and proposers.
3. **The same path for every proposer**: a person's edits, a model's proposal (MCP or the
   command bar) and an import package show their proposer and sources the same way.
4. **Shapes side by side**: the earlier and the proposed shape of a roof correction, split
   or merge in the 3D view before commit, and an earlier version's shape from the history.
5. **The case's step**: in the Berlin case a second draft on the court's storeys, opened
   before the first is committed; the trainee sees both values and decides with the survey.

Exit: in the Berlin case, with two drafts on one value and the first committed, the approver
of the second sees the value it was opened on, the committed one and the proposal, each with
source, author and reason, and the shapes side by side for a roof correction; afterwards the
history says which survey decided.

### R5 — Validate geometry, semantics and completeness

Status: steps 1–3 and 5–7 built (2026-12-07); 4 moved to R11. Berlin's tile, checked with EPSq's geometry rules,
already has about 140 folded polygons (val3dity 204), 70 solids with gaps or other shell
defects (302, 303, 305), 2 non-planar polygons (203) and 3 invalid rings (104). Until now a
roof correction, split or merge re-checked every surface it keeps, so such a defect blocked
a commit that did not cause it.

1. **Introduced or already there**: validation reads back the stored geometry of the
   features a change set reshapes, splits or merges (`readGeometryTree`); a defect they
   already had is a note, "Already in the data before this change", that never blocks; one
   the change makes or worsens is an error. The same defect is recognised by rule, val3dity
   code and the polygon's corners, whatever its ids or start point.
2. **Check what is stored**: "Check the geometry" in the inspector runs the same rules on a
   current feature and what it contains (`GET /geometry-check`), lists the defects already in
   the data with what to do, selects the surface each one is on, and runs again on request.
3. **Locate it in the 3D view**: "Show in the view" outlines the defective polygon, or a
   shell's open or overused edges, over everything in front of it and points the camera at it.
4. **Compared with val3dity**: moved to R11 (2026-12-07). EPSq's rules already report
   val3dity's codes; running val3dity itself on the case tile confirms them and needs its
   build (CGAL, GEOS, Eigen), which the release does not.
5. **A local code list**: stored codes checked against the lists the profile binds (the AdV
   lists in the Berlin case, which every code of the tile is in): "Missing or wrong"
   counts the features with a code outside its list and selects them, and the inspector says
   "not in its code list" instead of "code list unknown".
6. **An ADE, to test how the UI follows the metadata**: an ADE made up for the test (a
   namespace, a feature type under `con:AbstractConstruction` and a data type of two
   properties, registered in 3DCityDB's metadata tables as its documentation describes) is
   offered by the registry, created with a box, edited through its own form, committed, read
   back, counted as a layer under the ADE's name and found by an ADE property
   (`apps/server/src/ade.db.test.ts`); the inspector says which ADE defines a class. Built
   2026-12-07; checked in the editor with the ADE registered in the case stack. Not covered:
   properties an ADE adds to an existing class through an `ADEOf…` hook (OGC 20-010 §9.3),
   whose storage 3DCityDB v5's documentation does not describe, and importing ADE data, which
   citydb-tool 1.4 does not offer. A real ADE moved to R11.
7. **The case's step**: in the Berlin case, the court checked before it is changed: six
   defects of the tile (five folded surfaces, a gap in the shell of part `DEBE3DhP1MBX8AsD`),
   the gap shown in the view, none on the part the survey corrects. A change over a defective
   part that says it was already there is not part of the case: EPSq's roof, split and merge
   tools rebuild what they reshape, so the defect goes; the note comes with shapes imported
   from elsewhere that keep a defective polygon.

Exit: as in the table above.

### R6 — DTM, imagery and GIS layers as working references

Status: built (steps 1–4 and 7 on 2026-12-07, ADR-0021; 5 and 6 on 2026-12-08, ADR-0022). A GeoTIFF (strips or
tiles, uncompressed, LZW or Deflate, Cloud Optimized included; not BigTIFF), an ESRI ASCII Grid
or an XYZ grid dropped on the 3D view, or opened with **Import…**, is read in the editor
(`@epsq/geometry`, no new dependency): the panel says the grid, heights, cells without a
height and corner, takes the CRS and vertical datum from the file or asks (the database's CRS
as the stated default, the vertical datum "unknown" when left empty), and outlines where the
tile falls before **Add terrain** stores it in `epsq.terrain` with the file as its source
(name and SHA-256). The Model panel's **Terrain** section lists the layers with source, CRS,
vertical datum, grid, heights and who added them; each is shown or hidden, or made
see-through, in one click, and retired, not deleted. The view draws a layer from a mesh of at
most 400 points a side that the server makes and places with PostGIS; when the camera is
within a few hundred metres of the ground it also asks for the cells around its target, down
to the file's own (1 m for DGM1), and draws them in place of the whole there. A
`dem:TINRelief` in the database is not read yet. Files are read on the editor's main thread:
a 1 km DGM1 XYZ tile (about 30 MB of text) takes a few seconds.

Step 3: a new building, tree or object reads its ground from the terrain under it
(`POST /terrains/ground`): the lowest point along its outline, the convention Berlin's
buildings follow on the DGM1 (ADR-0021), with the highest beside it and the vertical datum.
Kept, the height cites the layer's file as a source of the change set. Step 4: the rule
`geometry.ground-offset` warns when what a change set shapes stands more than 0.5 m above or
2 m below the terrain, an offset the stored version already had marked as such; the
inspector's "Check the geometry" runs it on what is stored. On Berlin's tile, of 1,546
buildings and parts, 18 stand more than 0.5 m above the DGM1 (up to 3.5 m) and 73 more than
2 m below it (up to 4.5 m, a part of the Chinese embassy): data to look at, not to correct
blindly.

Step 5: the Model panel's **Map layers** section adds a map service by its address (**Add a
map service…**): EPSq reads a WMS's or WMTS's capabilities in the editor, offers its layers in
a CRS the model can use (the database's, else Web Mercator, else WGS 84), and keeps the
address as the layer's source with the licence it states; an XYZ address with `{z}/{x}/{y}`
needs no capabilities. Imagery is fetched by the editor (the service must allow it, CORS) and
laid on the terrain shown, whole and close up, or on a plane at the layer's height: the server
places a lattice over each surface in the service's CRS with PostGIS, the editor interpolates
within it. Berlin's TrueDOP 2024 WMS lies on the DGM1 in about 5 s as JPEG (2048 px over the
tile), 15 s as PNG. A GeoJSON, GeoPackage (read with `sql.js`, loaded only then) or Shapefile
(with its `.dbf`, `.prj`) dropped on the view, or a GeoJSON switched from **Import footprints**,
becomes a vector layer: its features are copied to `epsq.map_feature` with the file as source,
drawn in one colour near the camera, draped or at their own heights; a click shows a feature's
attributes, and the building and drawing tools snap to its corners and edges in plan. Each
layer is shown or hidden, moved up or down, made more or less opaque, draped or set at a
height, and retired. A wall's inspector lays a **facade image** on it: the person clicks the
same point in the image and on the wall, two or more times (two lay a rectified image, four or
more straighten a photo taken at an angle), sees the image laid as they go and, beyond four
points, how far each is from the others' fit; the image is kept in `epsq.facade_image` as a
survey of the wall, shown again with the wall, its points matched again or retired.
Textures in the model stay in R9.

Step 6: the **heights tool** (Z) asks for a point and shows, side by side, the model's height
there, each shown terrain layer's with its vertical datum and the difference, and the nearest
vector feature with heights within 3 m, so one can tell whether an offset comes from the
building, the terrain or the reference. The database's CRS is horizontal (EPSG:25833 in
Berlin): the model's vertical datum is not stated, and the card says so.

A terrain model is only useful if getting it in is as simple as opening a file. The person
has a DTM tile from a mapping agency, in the format it came in; EPSq takes it as it is, says
what it understood, and shows it.

1. **Import a DTM by dropping the file**: GeoTIFF (Cloud Optimized included), ESRI ASCII
   Grid (`.asc`) and XYZ grids (`.xyz`, `.txt`, as German states publish DGM1) through
   **Import…** or by dropping the file on the 3D view. EPSq reads the extent, resolution,
   horizontal CRS (from the file, or the database's as the stated default) and asks only
   what it cannot read, the vertical datum first; it shows where the tile falls on the model
   before anything is stored. Where a DTM lives (3DCityDB's Relief module, which keeps TINs
   but no rasters in v5, or a reference layer beside the database) is decided in an ADR
   first. A DTM already in the database as `dem:TINRelief` is read the same way.
2. **See it under the model**: the DTM drawn as a shaded surface under the buildings, as a
   layer with its source, capture date and CRS, shown, hidden or made see-through in one
   click; detail follows the distance, so a city tile stays fluid.
3. **Heights from the DTM**: the ground height a new building, tree or object stands on is
   read from the DTM where there is one, and its source recorded with it.
4. **Buildings against the ground**: a rule reports buildings floating above or sunk below
   the DTM beyond a tolerance, told from what is already in the data as in R5.
5. **Orthophotos and GIS layers**: WMS/WMTS imagery and vector layers (GeoJSON, GeoPackage,
   Shapefile) over the model, each with source, date and CRS.
6. **Where an offset comes from**: at a point, the heights of the building, the DTM and the
   reference side by side with their vertical datums, so one can tell which is off.
7. **The case's step**: Berlin's DGM1 under the court; the annex's ground checked against it.
   Built (2026-12-07): the case carries the DGM1 cut to the tile's buildings as a 1.8 MB
   GeoTIFF (`cases/berlin-mitte/dgm1/`, made from the two published 2 km sheets of XYZ, 35 MB
   zipped), the tutorial's step 5 drops it on the view before the annex is drawn, and
   `check.sql` finds it (step 10) and the annex standing on it, its height read from it and
   its file cited (step 11).

Exit: as in the table above, starting from a DTM file as the agency publishes it.

### R7 — Reuse by other tools and data exchange

Status: built 2026-12-08 (ADR-0023). EPSq writes to 3DCityDB as citydb-tool does
(ADR-0012), so any client of the database reads an edit as soon as it is committed; the
tutorial's step 7 does it with `psql`. What was missing was proof that the model leaves EPSq
and comes back the same, history included. On a copy of the case database, the history export
of ADR-0015 gave the court's earlier version the part with the new gable roof, and a filtered
export could not be imported at all.

`pnpm exchange` (and `pnpm case:export`) now exports the history as CityGML 3.0 Versioning,
one citydb-tool export per Version, and the current model as CityJSON; imports each into a new,
empty 3DCityDB; and compares them with the source fact by fact. Berlin's tile after the case's
commits reads back the same, 765 versions and 95,625 facts, in 43 s; so does a database where
every domain operation was committed (`--edits`), 13 versions. The first run found that EPSq
wrote an external reference's target as a nested row that citydb-tool ignores; the registry now
reads where 3DCityDB's mapping keeps such parts, and EPSq writes and reads them there. CityJSON
keeps less (external references, terrain intersection curves, unit URNs, vertices to 1 mm): the
check lists what, without failing (`docs/architecture/data-reliability.md`).

1. **Each version with its own parts**: the Versioning export joins one citydb-tool export per
   Version (`--validity-at`), so a part edited later keeps its earlier geometry in the earlier
   version; every renamed feature, parts included, keeps its objectid as `gml:identifier`; no
   empty transactions (ADR-0023).
2. **Export and read back**: one command exports the history as CityGML 3.0 Versioning and the
   current model as CityJSON with citydb-tool, imports each into a new, empty 3DCityDB and
   compares it with the source, fact by fact, for every version; it lists what differs.
3. **Every editing function**: the same check on a database where each domain operation
   (create, set a property, reshape, split, merge, add building parts) and each tool's classes
   are committed through the editing API. Each new operation joins it as it lands.
4. **The case's step**: the court exported and read back, its part showing the stepped roof in
   the first version and the gable in the second; the tutorial's step 8 (`pnpm case:export`).

CityJSON comes from citydb-tool, current model only: CityJSON 2.0 has no versioning. A writer
of EPSq's own waits for a format citydb-tool does not write.

Exit: as in the table above, on the case and on every editing function.

### R8 — Windows and openings (LoD 3)

Status: built 2026-12-08 (ADR-0024), exit met 2026-12-10. CityGML 3.0 lets a wall's
`con:fillingSurface` hold a `con:WindowSurface` or `con:DoorSurface`, in LoD 2 as in LoD 3;
CityGML 2.0 and Berlin's LoD 2 profile allow openings only from LoD 3. The maintainer chose an
LoD 3 shell beside the surveyed LoD 2 one: the first opening copies the feature's boundary
surfaces to LoD 3, cuts a hole (or, at the base, a notch) in the host wall and seals it with
the opening, so the LoD 3 solid stays closed and LoD 2 clients see the survey unchanged.

1. **Pick the wall, place and size**: **Windows and doors** (O) on a building, a building part
   or a wall; the wall is chosen in the panel, by where it faces and how wide it is, or
   pointed at, and F looks at it straight on from outside, cutting away a building that stands
   in front of it across a courtyard. Two clicks on a wall give opposite
   corners, the rectangle following the pointer with its width and height, snapped to the
   wall's ends and base and to other openings; the sizes can be typed (from the left, above the
   base, width, height). Once one is added (Enter), the next of its kind follows the pointer at
   that size, its sides, sill and head lining up with the others: one click places it.
   **Repeat** makes rows across the wall and up it (count and spacing), each copy its own
   opening. An opening on the base is a door. The preview draws the wall with its hole and the
   opening in its own tone. The view places openings without asking PostGIS: each wall's frame
   is transformed once, and over a wall the transform is affine to well under a millimetre.
2. **Correct it later**: the list of openings edits (moves, resizes, turns a window into a
   door) or removes each; an edited opening keeps its objectid, a wall's last opening removed
   ends its filling, and the last one of the feature ends its LoD 3 shell. One reshape per
   feature in a change set, updated by each step; taking out the only opening it added takes
   the reshape back. The feature's history names what each version added and removed inside
   it ("Added: door, window").
3. **Check it**: `geometry.opening-outside-host` finds an opening that does not seal its hole;
   the geometry rules check the LoD 3 shell like any other. A facade image (R6) laid on the
   wall is the reference to place them by: the case's photo of the gable end, matched by the
   wall's corners, shows its door and window where the tool placed them.
4. **Consistent in the database and the export**: tested on 3DCityDB (placed, read back, moved,
   removed) and in the exchange check (placed, moved, one removed): the history reads back the
   same as CityGML 3.0. CityJSON keeps the LoD 3 solid but citydb-tool reads it back without the
   openings (`docs/architecture/data-reliability.md`).

Roof correction, split and merge carry the openings into the new shape, each in the wall that
now holds it, and stop when one would lose its wall or no longer fit. Openings in roofs,
non-rectangular openings and LoD 3 made elsewhere wait for a case that needs them. The Berlin
case's survey adds a door and a window, taped in the gable end of the part whose roof the
trainee redrew; the tutorial's step 6 places them with the tool and `check.sql` step 12
measures them from the wall's left end. Trying it with the photo found the 3D view drawing
no wall that has an opening, since a feature holding drawn features was left out of the mesh;
a wall is now drawn around the doors and windows that fill it.

Exit: as in the table above, on the case's court.

### R9 — Textures and photos aligned to facades

Status: built (ADR-0025, accepted 2026-12-09), exit met on the case 2026-12-10. R6 lays a facade
photo on a wall by matching points and keeps it as a reference (ADR-0022); R9 makes it a
CityGML texture. In the wall's inspector, **Lay as texture** straightens the photo onto the
wall's plane over the wall's extent, keeps the result as a facade image derived from it, and
lays it in a theme the person names, with its source, in the open change set; the commit
writes an `app:ParameterizedTexture`, its image stored in the database, on every polygon of
the wall in that plane, LoD 3 and openings included. The coordinates are an affine function
of the plane, so a later commit that moves an opening, takes one out or corrects the roof
recomputes them on the rings it writes anew, and the texture stays aligned; before the commit,
a finding warns of a texture a new shape would drop. The change set lists each texture with an
Undo; the model panel's **Textures** section chooses the theme the
3D view draws. `pnpm exchange --edits` lays one on a wall with a window, edits the wall three
times and reads every version back the same from CityGML, and the current one from CityJSON.

The case's survey now has a photo of the part's gable end, taken at an angle from the
courtyard (constructed from the model, so `check.sql` step 13 knows where its corners are).
The tutorial's step 7 matches the wall's corners, lays it as a texture and commits it; the
points land within 7 px of where the photo shows them, the wall, door and window are
textured, and `pnpm case:export` reads the history back the same, the texture included.
CityJSON reads it back without the texture, as it does the openings it lies on. Matching
found that a click just off the wall, on the ground before its base, was moved onto the
wall's plane square to it, metres from where the person pointed: it now takes where the line
of sight meets the plane. A texture through a split has its test: each piece keeps its own
stretch of the image. In the case the roof correction comes before the photo; a texture
kept through a later roof correction, the window in its wall carried along, is in
`pnpm exchange --edits`.

Open: textures through a merge and on surfaces made in the same change set; laying one from
an LLM client.

Exit: as in the table above, on the case's court: a photo of the part's gable end, to be
added to the case's survey, lies on the wall, matches the door and window placed in R8, and
still does after the roof correction and an export read back.

## Planned work with no release assigned

### Choose and verify a database connection

Status: planned, with release and priority to be decided. Builds on the database access
already verified in [R1](#r1--open-read-and-query-an-existing-3dcitydb-v5). The
[deployment guide](../architecture/deployment.md) already covers both
the 3DCityDB v5 service in the Docker stack and an existing database configured through the
server's `PG*` settings. The bundled database runs where the stack is hosted. It is local to
the user's machine when the stack runs there.

1. **Choose a database during setup.** Give the deployment administrator a guided choice
   between using the database provided by the stack and connecting to an existing one,
   whether on the same host or remote. In the first version, each server has one active
   connection. Show which database the editor is using.
2. **Test before opening.** Check connectivity and authentication, the supported 3DCityDB v5
   versions, PostGIS, the `citydb` schema, and whether the project's completeness profile fits
   the database registry. Report whether the connection is unavailable, incompatible, read-only
   or ready for editing, with the reason and the next step. Testing a connection is read-only.
3. **Keep access explicit.** Use the database role's existing grants and verify TLS for remote
   connections. Keep credentials on the server and out of logs. Browsing remains available
   without the `epsq` ledger or write permissions when the role can read the model.
   Ledger setup and upgrades on an existing database are separate administrator actions in the
   `epsq` schema. Commits still require an identified person.
4. **Keep a change of database safe.** Check the new connection before replacing the current
   one, and warn about open drafts. On a successful switch, reload the registry, profile,
   access rights and editor state for the chosen database. Drafts remain tied to their original
   database and can be reopened there. A failed check leaves the current connection usable.

Put connection settings and checks in the server so a future desktop app can reuse them with
the same editor and API. A first desktop prototype could open a deployed EPSq instance. If a
later app runs the server on the user's machine, it can reuse the connection checks and store
any saved credentials in the operating system's credential store. Packaging 3DCityDB with the
app and synchronising offline edits are separate decisions.

A desktop project file is a follow-up for restoring a workspace on another machine or
opening several workspaces against the same database. Start with a versioned manifest
that names the database connection, records the view settings and points to any local
assets by paths relative to the project. Offer to locate an asset if it moved. Restore
database-backed references by ID once the connection is verified, as described in
[ADR-0026](../adr/0026-remember-reference-layer-view-choices.md).

Exit: an administrator opens the bundled database, then an existing 3DCityDB v5 with a reader
role and no `epsq` ledger. The editor identifies each target and explains the read-only mode.
Testing leaves the existing database unchanged. An incompatible target and a failed login
leave the working connection available. After explicit ledger setup, an identified person with
the required grants commits a change to the selected database and can trace it there.
