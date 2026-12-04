# Validation and completeness

Validation is continuous: after every operation and every source added, the editor asks the
server to validate the change set (`POST /change-sets/:id/validate`), so findings and the
commit's readiness are always current; nobody has to press Validate. The server validates the
whole change set each time and again before commit. When a change set grows past the budget
(300 ms for 500 features, docs/ux/revision-plan.md decision 3), validating the affected
features only is the next step.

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
so results compare with external tools. CityDoctor2 can be run server-side as an additional
check in M2+.

## Geometry rules

They run on every feature a change set creates when it is validated. A polygon a solid
shares with a boundary surface is checked once, on the surface.

| Rule                          | val3dity codes               | Default tolerance             |
| ----------------------------- | ---------------------------- | ----------------------------- |
| `geometry.invalid-ring`       | 101, 102, 104                | corners within 1 mm are one   |
| `geometry.non-planar-polygon` | 203                          | 1 cm from the polygon's plane |
| `geometry.folded-polygon`     | 204                          | 20° between triangle normals  |
| `geometry.invalid-shell`      | 301, 302, 303, 305, 307, 405 | corners within 1 mm are one   |

Planarity and folds are checked only on polygons whose rings are sound. Not checked yet:
shell self-intersection (306), interior rings (201, 205–208) and overlapping building parts
(601). Geometry of features that already exist is not re-checked: Gromatica does not change it.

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

## Completeness profiles

"Complete" depends on the project. A **profile** (ADR-0013) is a versioned JSON file in the
project, comparable in spirit to buildingSMART IDS for IFC, named by `GROMA_PROFILE` and
checked against the registry when the server starts:

```json
{
  "id": "example-lod2",
  "version": 1,
  "title": "Example LoD 2",
  "required": [{ "class": "bldg:Building", "properties": ["bldg:function", "bldg:roofType"] }],
  "codeLists": {},
  "blocking": []
}
```

- `required`: properties every current feature of the class, or of a subclass, must have.
  `completeness.required-property` (warning) reports the ones a change set leaves missing on
  the features it creates or edits; the finding names the profile as `id@version`.
- `codeLists`: the registered code list a property's codes without a code space come from.
  `semantic.codelist-value` checks those codes against it, and the inspector and editor show
  and offer its entries.
- `blocking`: rules whose warnings block a commit, for stricter projects.

The editor shows the profile's requirements where they apply: missing required properties in
the inspector, required ones first when adding a property, and a Completeness tab that counts,
per class and requirement, the current features that lack it, with a bulk edit to fill them
in. Not yet: requirements per level of detail, value ranges, per-rule tolerances.

## Finding lifecycle

`open` → `resolved` (fixed by a later change) or `waived` (accepted, with reason and person).
Waivers are visible in the feature's history and in reports. Blocking findings prevent commit;
non-blocking ones travel with the change set.
