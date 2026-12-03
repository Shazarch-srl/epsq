# Validation and completeness

Validation is continuous: after every operation in the browser (affected features only) and in
full on the server before commit.

## Rule categories

| Category       | Examples                                                                                                          | Typical severity |
| -------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------- |
| `geometry`     | non-planar polygon, ring self-intersection, shell not closed, wrong orientation, opening outside its host surface | error            |
| `semantic`     | property type mismatch, invalid codelist value, wrong relation target, LoD inconsistency                          | error / warning  |
| `completeness` | required properties missing according to the active **profile**                                                   | warning          |
| `provenance`   | change set without source, value without source in a strict profile                                               | error            |

Geometry rules align with **val3dity** error codes (e.g. 203 non-planarity, 302 shell not
closed) and store them in `details.val3dityCode`, so results compare with external tools.
CityDoctor2 can be run server-side as an additional check in M2+.

## Rules

A rule has a stable `id` (`geometry.non-planar-polygon`), an integer `version`, a category, a
default severity, and a pure `check` function returning findings. Bump `version` when behaviour
changes: findings in the ledger reference `(id, version)`.

## Completeness profiles

"Complete" depends on the project. A **profile** declares, per class and LoD, which properties
are required, which codelists are allowed, and which rules are blocking. Example intent:

> Municipal LoD2 profile: every `Building` has `function`, `roofType`, `measuredHeight` with a
> source; roof surfaces are planar within 2 cm.

Profiles are versioned files in the project, comparable in spirit to buildingSMART IDS for IFC.
The database completeness view (M2) summarises open findings by class, area and profile rule.

## Finding lifecycle

`open` → `resolved` (fixed by a later change) or `waived` (accepted, with reason and person).
Waivers are visible in the feature's history and in reports. Blocking findings prevent commit;
non-blocking ones travel with the change set.
