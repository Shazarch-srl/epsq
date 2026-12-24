# Validation and completeness

Validation is continuous: after every operation and every source added, the editor asks the
server to validate the change set (`POST /change-sets/:id/validate`), so findings and the
commit's readiness are kept current. The server validates the whole change set after each
edit and again before commit. The interactive validation target is 300 ms for 500 features.
If measurements exceed that target, limit interactive checks to the affected features and
keep full validation at commit.

## Rule categories

| Category       | Examples                                                                                                          | Typical severity |
| -------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------- |
| `geometry`     | non-planar polygon, ring self-intersection, shell not closed, wrong orientation, opening outside its host surface | error            |
| `semantic`     | property type mismatch, invalid codelist value, wrong relation target, LoD inconsistency                          | error / warning  |
| `completeness` | required properties missing according to the project's **profile** (`completeness.required-property`)             | warning          |
| `provenance`   | change set without source, value without source in a strict profile                                               | error            |
| `concurrency`  | another open change set edits the same feature; a feature changed since the change set was opened                 | warning          |

Geometry rules align with **val3dity** error codes
(<https://val3dity.readthedocs.io/develop/errors/>) and store them in `details.val3dityCode`,
so results can be compared with external tools. The [roadmap](../product/roadmap.md#r11--external-validation-and-an-ade)
tracks the comparison with val3dity.

## Geometry rules

They run on every feature a change set creates, and on the new shape of every feature it
reshapes (ADR-0017), when it is validated. A polygon a solid shares with a boundary surface is
checked once, on the surface.

| Rule                          | val3dity codes               | Default tolerance             |
| ----------------------------- | ---------------------------- | ----------------------------- |
| `geometry.invalid-ring`       | 101, 102, 104                | corners within 1 mm are one   |
| `geometry.non-planar-polygon` | 203                          | 1 cm from the polygon's plane |
| `geometry.folded-polygon`     | 204                          | 20° between triangle normals  |
| `geometry.invalid-shell`      | 301, 302, 303, 305, 307, 405 | corners within 1 mm are one   |

Planarity and folds are checked only on polygons whose rings are sound. Not checked yet:
shell self-intersection (306), interior rings (201, 205–208) and overlapping building parts
(601).

### Openings

`geometry.opening-outside-host` (ADR-0024) checks that each window or door seals an opening of
the wall it fills (`con:fillingSurface`): every corner of its polygons lies within 1 cm of the
plane of one of the wall's polygons and within 1 mm of that polygon's outline or the edge of
one of its holes. The wall may be one polygon with a hole, as the opening tool draws it, or
several polygons leaving a gap around the opening, as LoD 3 models converted from BIM often
are. It runs wherever the geometry rules do and has no val3dity code: val3dity
does not read which surface fills which. The holes themselves are checked as rings
(`geometry.invalid-ring`); their placement inside the outline (201, 205–208) is not yet.

### Against the terrain

Where a terrain layer lies under it (ADR-0021), `geometry.ground-offset` compares a feature's
lowest height with the terrain's lowest point along the outline of its faces lying there: a
warning beyond 0.5 m above or 2 m below, the spread Berlin's LoD 2 tile keeps on its DGM1.
It runs on what a change set creates, adds as building parts, reshapes, splits and merges; the
server reads the terrain along each outline (`groundAlongOutline` in `@epsq/db`) and passes the
readings to validation, which stays pure. No layer under it, no check. Its details give the
heights, the offset, the layer and its vertical datum. It has no val3dity code. An offset the
stored version had at the same height on the same terrain is one already in the data (below).

### Introduced or already in the data

Existing data has defects of its own: Berlin's LoD 2 tile, for one, has folded polygons and
solids with gaps. A reshape, split or merge keeps surfaces of the stored feature, so its new
shape can carry them. Validation therefore reads back the stored geometry of every feature a
change set reshapes, splits or merges (`readGeometryTree` in `@epsq/db`) and runs the same
rules on it. A finding the stored version already had becomes a note (severity `info`,
`details.alreadyThere: true`, message "Already in the data before this change: …") that never
blocks the commit, whatever the profile says; a defect the change makes or worsens stays an
error. Two findings are the same defect when rule, val3dity code and the polygon's corners
to the millimetre match (for a shell, the feature): ids and a ring's start point may differ.

### Textures a new shape drops

A commit that replaces a textured surface's geometry gives the new rings texture coordinates
only where it can (ADR-0025, decision 6): from a texture of the same theme on the same
top-level feature whose coordinates are affine in its plane, on a polygon that lies in that
plane, faces its front and reaches into the image. `semantic.texture-dropped` tells the person
beforehand, as a waivable warning on the surface and theme, when none of the new polygons
qualifies: the wall left the plane, its texture follows no plane (an atlas, a photo not
rectified), or a merge carried it into a feature without such a texture. The server reads the
stored textures and their maps (`readStoredTextures` in `@epsq/db`, the same fit the commit
uses) and passes them to validation. No finding for a geometry the change set leaves alone,
which is copied with its texture, for one that ends with its surface, or for a texture the
change set lays or takes off itself.

### What an import leaves out

A feature imported from CityGML records what of the file it does not hold (`leftOut` in its
generator's inputs, ADR-0038). `provenance.import-left-out` reports it as a waivable warning,
once per kind of content and reason, with how many there are and on which features. Taking the
feature out of the change set takes its warnings along. An imported link to a feature that is
neither created nor current is an error, as for an edited one.

### Checking what is stored

`GET /geometry-check?objectid=` runs the geometry rules on a current feature and the features
it contains, as stored, the terrain under it included, and answers the defects and how many
polygons were read; nothing is written. In a geographic database CRS it refuses (409) and
says why: its tolerances are metres. Each defect comes with where it is (`at`, Earth-centred lines, as the 3D view draws):
the polygon's rings, a shell's open (302) or overused (303) edges, or the faces flipped (307);
a solid in pieces (305) has none. The inspector offers it as "Check the geometry" under
Structure and shape: each defect says what to do, outlines itself in the 3D view through
whatever is in front of it ("Show in the view") and selects the surface it is on.

## Rules

A rule has a stable `id` (`geometry.non-planar-polygon`), an integer `version`, a category, a
default severity, and a pure `check` function returning findings. Bump `version` when behaviour
changes: findings in the ledger reference `(id, version)`.

## Concurrent drafts

A commit replays its operations on the features' current versions (ADR-0010), so of two
change sets setting the same property the one committed second wins. Validation tells both
people early, as waivable warnings:

- `concurrency.overlapping-draft`: another open (draft or validated) change set edits or
  creates the same feature; the finding names it and its author.
- `concurrency.changed-since-opened`: a feature this change set edits got a new version from
  another commit after this change set was opened; check its history before committing.
  The Change set panel shows that commit and the values it left next to the proposal
  (`data-reliability.md`, "Before and after").

## Completeness profiles

"Complete" depends on the project. A **profile** (ADR-0013) is a versioned JSON file in the
project, comparable in spirit to buildingSMART IDS for IFC, named by `EPSQ_PROFILE` and
checked against the registry when the server starts:

```json
{
  "id": "example-lod2",
  "version": 1,
  "title": "Example LoD 2",
  "required": [
    {
      "class": "bldg:Building",
      "properties": ["bldg:function", "bldg:roofType"]
    }
  ],
  "codeLists": {},
  "blocking": []
}
```

- `required`: properties every current feature of the class, or of a subclass, must have.
  `completeness.required-property` (warning) reports the ones a change set leaves missing on
  the features it creates or edits, and on the features containing those; the finding names
  the profile as `id@version`. A feature with parts has a property when it has it itself or
  every part has it: a Building whose BuildingParts each have a `roofType`, as AdV data
  records it. The finding then goes on each part that lacks it, where it is filled in or
  waived with a reason (an underground part, say). Parts are the features contained through
  a property whose target shares with the class the ancestor that declares the property
  (`partProperties` in `@epsq/schema`): `buildingPart` for `roofType`, which
  [`AbstractBuilding`](https://docs.ogc.org/is/20-010/20-010.html#AbstractBuilding-section)
  declares, but not rooms or installations.
- `codeLists`: the registered code list a property's codes without a code space come from.
  `semantic.codelist-value` checks those codes against it, and the inspector and editor show
  and offer its entries. Codes already stored are checked the same way, in the database
  (`countOutsideLists`, `GET /completeness/code-lists`): a code whose own code space is a
  registered list is judged by that list, one without by the profile's; a code space no
  list is registered under is not judged. A change set only checks the values it edits, so a
  wrong stored code never blocks a change that does not touch it.
- `blocking`: rules whose warnings block a commit, for stricter projects.

The editor shows the profile's requirements where they apply: missing required properties in
the inspector (on a building with parts, "Missing on 2 of 5 parts", which selects them; a
selection of parts counts what their building asks of them), required ones first when adding a property, and a Completeness tab that counts,
per class and requirement, the current features that lack it, with a bulk edit to fill them
in. The same list, "Missing or wrong" in the Model tab, counts per class the features with a
code outside its list, and the inspector marks such a code "not in its code list". Not yet: requirements per level of detail, value ranges, per-rule tolerances.

## Finding lifecycle

`open` → `resolved` (fixed by a later change) or `waived` (accepted, with reason and person).
Waivers are visible in the feature's history and in reports. Blocking findings prevent commit;
non-blocking ones travel with the change set.

A delivered model can hold thousands of small defects, so findings of the same problem are
judged together. Each finding a change set answers with has a `kind` (`kindOf` in
`@epsq/validation`): its rule and version, its severity, whether it was already in the data,
and the details that say what is wrong (a val3dity code, a missing property, a code outside its
list) rather than where or by how much. The findings of a rule that is not listed there are each
their own kind, so a new rule groups nothing until someone decides that it may. The change set
panel shows one entry per kind, which unfolds into its findings, and the agent's tools answer
with one entry per kind, its count and the first features it is on.

`POST /change-sets/:id/waive` accepts the findings a person names, all of them or none, with one
`reason`, recorded with each finding; then it validates the change set again. It takes finding
ids, not a kind: a person accepts what they were shown. If one of them is no longer open, because
the change set was validated again in the meantime, nothing is accepted. Findings that guard an
invariant (`isWaivable`) are always refused.
