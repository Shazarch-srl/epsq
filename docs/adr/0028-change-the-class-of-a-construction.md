# ADR-0028: Change the class of a construction; a new feature takes its place

- Status: Proposed
- Date: 2026-12-09

## Context

Existing models often record a construction under the wrong class. The Berlin model stores
its bridges and locks as `bldg:Building`, and models made from meshes or footprints often
store everything that way. Such a feature cannot be maintained as what it is. Its attributes,
code lists, completeness profile and part tool are those of a building. Drawing it again
would lose its surfaces' identities, its textures and the link to its history.

CityGML 3.0 gives every construction the same surfaces and the same construction attributes.
`con:AbstractConstruction` is the superclass of `bldg:AbstractBuilding`,
`brid:AbstractBridge`, `tun:AbstractTunnel` and `con:OtherConstruction`
([OGC 20-010 §§7.15, 8.15.1.1](https://docs.ogc.org/is/20-010/20-010.html)). It declares
`con:height`, `con:dateOfConstruction`, `con:conditionOfConstruction` and the others. The
Construction module's thematic surfaces bound any of them (ADR-0027). What differs is each
module's own properties, such as `bldg:function`, `bldg:roofType` and `bldg:buildingPart`
against `brid:function` and `brid:bridgePart`, and their code lists.

On identity (§6.2.1, §8.2.1.4), `identifier` is the same for every version of one real-world
object, and `featureID` tells the versions apart. Versioning (§7.13) writes `insert`, `delete`
and `replace` transactions and has no lineage between features (ADR-0018). EPSq keeps one
objectid across the versions of a feature (ADR-0003). The surface class tool already decided,
by the maintainer's choice, that a feature keeps its class for its whole life: a surface given
another class ends, and a new one with a new objectid takes its place (ADR-0017 point 2).

Options for how a class changes:

- **(A) Draw it again.** Delete, then create anew. It loses surface identities, textures,
  openings and every attribute, and nothing links the two.
- **(B) Same objectid, new class.** A version chain whose class changes. This contradicts the
  surface tool's rule. citydb-tool and other readers expect one class per object id.
- **(C) A new feature takes its place.** The construction ends, and a copy of its tree with
  the new class and a new objectid replaces it. The ledger records that the new feature
  derives from the old one.

## Decision

1. **Option (C).** One operation, `change-feature-class` (`objectid`, `baseVersion`,
   `className`, `newObjectid`, `dropped`), reverted with `revert-class-change`. At commit the
   current version's tree is copied, as every commit copies it (ADR-0010). The copy's root
   then takes the new class and objectid. Everything else stays: geometry, boundary surfaces
   and their objectids, openings, appearances, the `identifier` and every property the new
   class has. The old version is terminated. The ledger records the new feature as created and
   derived from the old one, which the PROV export writes as `prov:wasDerivedFrom` (ADR-0018).
2. **Which classes.** A construction takes the class of another construction: a concrete,
   top-level subclass of `con:AbstractConstruction`, read from the registry (ADR-0002, as
   ADR-0027 does for parts). Today that means Building, Bridge, Tunnel or OtherConstruction.
   The tool never guesses the class from a dataset's codes. Proposing one from them is a
   profile's job (ADR-0013), left for later.
3. **What is not carried.** A property the new class does not have, by its qualified name in
   the registry, is not carried: `bldg:function` on a bridge, say. The tool lists such
   properties before the person adds the change, and the operation records them (`dropped`).
   The server checks the list again when appending and at commit. The old version keeps them
   in its history. A feature that contains other features through a property the new class
   lacks is refused with the reason, such as a building's parts going into a bridge. Changing
   those parts too is left for later.
4. **Alone on its feature.** A change set holds no other operation on a feature whose class
   it changes. Attributes are set on the new feature once the change is committed.

## Consequences

The Michaelbrücke can become a `brid:Bridge` and keep its surfaces, then take a ground
surface and bridge parts. A building recorded as a tunnel portal or a shed can do the same.

The surface class tool and this one are one action, "Change its class", in the inspector's
header beside the class of a boundary surface or of a construction that can take another
class; the command bar reaches it too. It draws nothing, so it needs no place in the tool bar.

Follow-ups: changing the class of a construction with parts (each part takes the new class's
part class), an MCP tool for proposing the change, and a profile that proposes a class from
a dataset's codes.
