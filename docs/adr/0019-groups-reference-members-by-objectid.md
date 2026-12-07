# ADR-0019: Group features as CityObjectGroups that reference their members by objectid

- Status: Proposed (CityObjectGroup chosen by the maintainer on 2026-12-07 over editor-only
  saved selections)
- Date: 2026-12-07

## Context

People maintaining a city model work on sets of features: a block, a campus, the buildings a
survey covered, the result of a search. The editor's selection group (Shift+click) holds such
a set only until the next click.

CityGML 3.0 has a module for this (OGC 20-010, CityObjectGroup module): a
`grp:CityObjectGroup` is a city object that gathers others "according to some user-defined
criteria", with `class`, `function` and `usage` codes and, per member, a `grp:groupMember`
of type `grp:Role`: the member, by reference, and an optional `role` string. 3DCityDB v5
stores the group as a FEATURE row and each member as a PROPERTY `groupMember` whose nested
`groupMember` row points at the member's FEATURE row (`val_feature_id`) with
`val_relation_type = 0` (_relates_, not _contains_). The alternative, saved selections kept by
the editor, would be lost on export and invisible to other tools.

Versioning makes the reference move: a commit copies the edited feature's tree to new rows
and terminates the old ones (ADR-0010), so a member edited after the group was made is no
longer the row the group points at. ADR-0010 left this open ("read paths must resolve them by
objectid").

## Decision

1. **Groups are `grp:CityObjectGroup` features.** The group tool (G, with two or more features
   selected) makes one with a name (`core:name`), its members and an optional role shared by
   all. It is an authoring tool in the sense of ADR-0002: it declares the class and its member
   property once (`GROUP` in `@epsq/core`).
2. **Made by existing operations.** A `create-feature` of the group (no geometry), a
   `set-property` of its name and one of `grp:groupMember`, whose values are `grp:Role`
   inputs with the member's objectid as the value of the nested `grp:groupMember`. A property
   input may name a feature by objectid only where the registry declares a `relates`
   reference; references that contain stay the geometry tools' (ADR-0012).
3. **Written to the current row.** At commit the objectid becomes the `val_feature_id` of the
   member's current row (the newest, when the same commit has just copied it), with
   `val_relation_type = 0`. A member with no current version fails validation
   (`semantic.feature-current`, not waivable) and the commit.
4. **Read by objectid.** When a current feature is read, a `relates` reference to a row since
   terminated stands for the current version with the same objectid; an earlier version of the
   group is read with the rows it pointed at. A member edited later therefore stays in the
   group without a new version of the group.
5. **Members are edited by the group tool**, not in the generic attribute editor: a data type
   that holds a reference is not offered there.

## Consequences

- Groups travel with the data, as references other CityGML tools read. Exporting a group whose
  members were edited after it (a reference to a terminated row) is not yet checked with
  citydb-tool; the member's objectid is the same, so the `xlink:href` should resolve.
- A member that ends (merged into another, ADR-0018) stays referenced at its last row until
  the group is edited.
- Changing a group's members, `class`, `function` and `usage` in the editor, and a group's
  parent (`grp:parent`), are not built yet. Over MCP, `propose` takes `groups`.
- The same rule serves other `relates` references when a tool needs them.
