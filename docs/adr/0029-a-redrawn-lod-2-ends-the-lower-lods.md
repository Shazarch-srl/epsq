# ADR-0029: A redrawn LoD 2 ends the lower LoDs of what it redraws

- Status: Accepted
- Date: 2026-12-10

## Context

CityGML lets a feature have several LoDs at once: each is a separate representation of the
same object, held by its own properties (`core:lod1Solid`, `core:lod2Solid`, a surface's
`core:lod1MultiSurface` and `core:lod2MultiSurface`; [OGC 20-010](https://docs.ogc.org/is/20-010/20-010.html),
Core module). Models from
other producers use this. 3DBAG gives every building LoD 0, LoD 1 and LoD 2, and stores each
boundary surface once per LoD (docs/architecture/compatibility.md).

The tools that change a construction's shape (roof correction, split, merge) rebuild its
LoD 2 from its footprint and heights (ADR-0017, ADR-0018). They read the surfaces of one LoD,
the highest below 3. Until now, applying their tree to such a feature ended the LoD 1 surfaces,
as the tree does not list them, and kept the LoD 1 solid unchanged. The model was left with an
LoD 1 that no longer matched its LoD 2 and had lost half its LoD 1. A split would also leave
the whole LoD 1 block on the piece that continues.

The options were to end the lower LoD, to build it again from the new LoD 2, or to keep it
unchanged. LoD 3 made elsewhere is already refused rather than lost (ADR-0024 point 5). Asked,
the maintainer chose (2026-12-10) to end it.

## Decision

1. **A rebuild of LoD 2 ends every lower LoD of what it redraws.** When the feature read by
   `readPart` has geometry below LoD 2, on itself or on its surfaces (`lowerLod`), the tool's
   tree declares it: `endsBelowLod: "2"` on the root of the reshape. The commit removes every
   geometry property below that LoD from the feature's new version and from the features it
   keeps. Surfaces that had only lower-LoD geometry are not in the tree, so they end too.
2. **The earlier version keeps it.** Nothing is deleted from the model: the terminated version
   still holds the lower LoD (ADR-0003), and the history and the Versioning export show it.
3. **The person is told.** The roof, split and merge tools say that the lower LoD ends with the
   change, before it is added to the change set.
4. **Only what is redrawn.** On a split the new piece has no lower LoD. On a merge the merged
   features end whole. The parent of a redrawn building part keeps its own geometry, such as a
   building's LoD 0 footprint. Tools that do not rebuild LoD 2 (attributes, surface classes,
   openings, class change) leave every LoD as it is.

## Consequences

- 3DBAG's buildings can be corrected, split and merged. After the change they have LoD 2 only,
  plus the parent's LoD 0, which the person sees in the inspector's LoD badges.
- A model whose users need LoD 1 must derive it again after such an edit. Generating an LoD 1
  block from the new LoD 2 is a possible later tool; it would add geometry, not change this rule.
- `endsBelowLod` is a new field of the feature tree, validated in `@epsq/core` and applied in
  `packages/db/src/reshape.ts`. Exporting and reading back an edited 3DBAG tile is part of the
  compatibility check.
