# ADR-0027: Edit every construction, not only buildings

- Status: Proposed
- Date: 2026-12-09

## Context

EPSq should open the city models that already exist and edit them, not only the buildings
it draws. Those models hold bridges, tunnels and other constructions beside buildings, and
datasets often record one as another: the Berlin model stores bridges as `bldg:Building`.

CityGML 3.0 gives every construction the same boundary surfaces. `con:AbstractConstruction`
is the superclass of `bldg:AbstractBuilding`, `brid:AbstractBridge`, `tun:AbstractTunnel`
and `con:OtherConstruction`. Each of them is bounded by the Construction module's thematic
surfaces (`con:GroundSurface`, `con:WallSurface`, `con:RoofSurface`, `con:ClosureSurface`…),
with their openings ([OGC 20-010 §§7.15 and 8.15.1](https://docs.ogc.org/is/20-010/20-010.html)).
Building, Bridge and Tunnel also each contain parts of their own kind, with the same
pattern:

- `bldg:buildingPart` → `bldg:BuildingPart` (§8.17.1.3);
- `brid:bridgePart` → `brid:BridgePart` (§8.16.1.2);
- `tun:tunnelPart` → `tun:TunnelPart` (§8.18.1.3).

In each pair the whole and its part share an abstract superclass (`AbstractBuilding`,
`AbstractBridge`, `AbstractTunnel`). `con:OtherConstruction` has no parts. 3DCityDB v5
records these properties, their targets and their `contains` relation in its metadata
([3DCityDB v5 Feature module](https://docs.3dcitydb.org/latest/3dcitydb/feature-module/)).

The shape tools (roof correction, split, merge, openings, surface classes) read and write
the Construction module's surfaces and never check the class of the feature they bound.
The part tool (ADR-0020) accepts only a `bldg:Building` and makes only `bldg:BuildingPart`.

## Decision

- The shape tools apply to every construction: a feature whose boundary surfaces are
  Construction surfaces, whatever its class. Their checks and messages speak of the shape,
  never of a building class.
- The part tool applies to every construction that contains parts of its own kind. EPSq
  reads that relation from the registry, not from a list of classes (ADR-0002): it is the
  class's `contains` property whose target shares the class's direct superclass, both
  concrete. Only a `con:AbstractConstruction` qualifies, since the tool builds closed shells
  standing on the ground: a road contains its sections in the same pattern. The tool
  adds parts of that class through that property. The operation keeps its recorded name,
  `add-building-parts`, so that existing change sets read the same.
- The creation tools still make buildings. Changing the class of a feature (a bridge stored
  as a building) is a separate decision: it ends one feature and starts another (ADR-0017),
  and which attributes carry over between two classes needs its own rules.

## Consequences

A bridge or tunnel imported with its parts can be extended with more parts. A bridge
imported without parts can take its first part, as a building can.

The editor learns which classes take parts from the class list the server reads from the
registry. A draft tells its parts from its surfaces by the property that holds them, so it
needs no class at all. Tests cover a bridge beside a building where the part tool reads
classes. Its messages speak of the feature and its parts, not of a building. Its internal
names (`BuildingParts…`, `assembleBuilding`) keep the building vocabulary of ADR-0020, the
case they were written for, and are not renamed here.

The shape tools on bridges and tunnels are checked on data the dev database does not hold.
That needs a dataset with them, such as the CityGML 3.0 samples or PLATEAU.
