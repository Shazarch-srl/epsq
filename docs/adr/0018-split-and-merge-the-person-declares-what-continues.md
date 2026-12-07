# ADR-0018: Split and merge buildings and parts; the person declares which one continues

- Status: Accepted (2026-12-07; options (A) and (ii) chosen by the maintainer)
- Date: 2026-12-07

## Context

R3 step 5 is "split and merge, ordered by how often maintenance needs them" (roadmap). In
maintenance, a model's buildings are split and merged for these reasons, most frequent first:

1. **A part split in two**: one side of a part has another roof or height than the rest (a
   survey finds a lower wing). In Berlin's data, a part is exactly such a piece of a
   building.
2. **A building split in two**: two houses recorded as one, or a building divided with its
   parcel.
3. **Two parts merged**: they turn out to have the same roof and height.
4. **Two buildings merged**: an extension joined them, or the data had one building twice.

What CityGML says:

- A Building is "a free-standing, self-supporting construction"; a BuildingPart "would be
  considered a Building, if it were not part of a collection of other BuildingParts"
  (`building.xsd`, OGC 20-010 Building module). So case 1 and 3 stay inside one Building, and
  case 2 and 4 change which Buildings exist.
- `identifier` is the same for all versions of one real-world object (OGC 20-010 §6.2.1,
  §8.2.1.4). Whether a piece of a split is "the same object" as before is not said.
- Versioning (OGC 20-010 §7.13; `versioning.xsd`): a transaction is `insert` (only
  `newFeature`), `delete` (only `oldFeature`) or `replace` (one old, one new). The transition
  types `fork` and `merge` are about city model _versions_ ("alternative city model versions",
  "converge multiple versions"), not about splitting or merging city objects. **The standard
  has no lineage between different features**: a split is one `replace` plus `insert`s, or
  `delete` plus `insert`s.

So which feature continues after a split or a merge is ours to decide. EPSq already decides
identity by declaration, never by geometry (ADR-0017 point 2); the commit, ledger and export
handle a reshaped, created or terminated feature.

Options for **which feature continues**:

- **(A) The person picks, the tool proposes the larger.** After a split, the piece with most of
  the old footprint keeps the objectid by default, and the person can give it to the other
  piece. After a merge, the larger one continues and the other ends; again the person can
  choose. Transactions: `replace` + `insert` (split), `replace` + `delete` (merge). What points
  at the continuing feature (an address, a cadastre reference, a facade survey) still resolves.
- **(B) Everything new.** Every input ends, every result is new: `delete` + `insert`s.
  Symmetric and simple; every outside reference stops, also in the common case of a small wing
  split off a large building that is obviously still the same building.
- **(C) The larger continues, always.** As (A) without the choice. Predictable, but wrong when
  the piece that matters is the smaller one (the house that keeps the parcel's address).

Options for **attributes** of the pieces:

- **(i) Copied to every piece**, external references included; the person then corrects what
  differs.
- **(ii) Copied to every piece except external references** (cadastre and other system ids),
  which stay with the continuing piece only: the outside system's object is the continuing
  one.

## Decision

1. **Operations.** `split-feature` (one current feature, a cut line in plan) and
   `merge-features` (two or more current features of the same class, under the same parent if
   they are parts). Each records the resulting trees (`NewFeature`, ADR-0012) built by the
   geometry kernel, with the tool and its inputs. Only footprint-based buildings and parts are
   split or merged (LoD 1 and 2 built by EPSq's tools, or read like `readPart`); anything else
   is refused with a reason.
2. **Identity by declaration** (ADR-0017 point 2), with option (A): the continuing piece keeps
   the objectid, the others are created. Surfaces follow rule (B) of ADR-0017 on each piece:
   ground and surfaces on kept footprint edges continue on the piece that continues; the cut
   gets new walls (or closure surfaces between parts of one building); roofs are rebuilt.
3. **Lineage in the ledger.** Every created or terminated feature of a split or merge records
   the objectids it came from or went into. The PROV export (`/prov`) writes it as
   `prov:wasDerivedFrom`, since CityGML Versioning cannot (ADR-0015 writes the transactions).
4. **Attributes** with option (ii).
5. **Order of work**: case 1 (split a part), then 3, 2, 4.

## Consequences

- With (A), the common case keeps references and history: the large building split by a small
  wing is still itself. The person sees which piece continues before adding to the change set.
- A split building's other piece starts a history of its own, with its origin in the ledger and
  in PROV, not in CityGML Versioning, which has no place for it.
- Splitting needs a cut line that crosses the footprint exactly twice; a cut through a
  courtyard, or merging footprints that do not touch, is refused.
- Textures on rebuilt surfaces are not carried over, as for a roof correction (ADR-0017).
- Built first (2026-12-07): `split-feature` records `feature` (the continuing piece's tree),
  `pieces` (the new trees, inserted under the same parent by the same property) and
  `notInherited` (the properties the geometry tool keeps back, so no package below it names a
  CityGML property). A later split or reshape of the same feature replaces it in the change
  set. Since a building without parts is read like a part, the same tool also covers case 2.
- Then (2026-12-07): `merge-features` records `feature` (the continuing one's tree over the
  joined footprint) and `merged` (the objectids that end in it, of its class and under its
  parent, checked at commit). Footprints must share a stretch of wall without overlapping or
  enclosing a gap; walls on the others' edges are new, of the class they had. Buildings without
  parts are merged by the same tool (case 4).
- Over MCP (2026-12-08), `propose` takes `splits` (a cut, a roof per side, optionally which
  side continues) and `merges` (objectids, the roof, optionally which continues), built by
  the same kernel from the features' surfaces; the defaults are the tools' own.
