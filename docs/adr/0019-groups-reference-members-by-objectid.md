# ADR-0019: Group features as CityObjectGroups that reference their members by objectid

- Status: Accepted (2026-12-07; CityObjectGroup chosen by the maintainer over editor-only
  saved selections; accepted once members could be changed and the export was checked with
  citydb-tool 1.4.1)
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

1. **Groups are `grp:CityObjectGroup` features.** The group tool (K, with two or more features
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
4. **Kept on current rows.** A commit that gives a feature a new version also gives one to
   every current feature with a `relates` reference into its tree (a group to its members,
   and a group of groups to that group), the reference moved to the copy. Every reference in
   the current model therefore points at a current row: citydb-tool exports a reference to a
   terminated row not at all, so a member edited after the group would otherwise drop out of
   the export (checked on 2026-12-07). A member that ends (merged into another, ADR-0018)
   stays referenced at its last row. Moving references in place would be an UPDATE of
   committed rows (ADR-0003); a new version of the group is what changed, and its history
   says which change set moved it.
5. **Members are changed by the group tool**, not in the generic attribute editor (a data
   type that holds a reference is not offered there): a group selected with other features,
   then K, adds them (with an optional role) or takes them out; the members kept keep their
   roles, and a group keeps at least one member. The change is one `set-property` of
   `grp:groupMember` with the whole new list. Over MCP, `propose` takes `groupMembers`.

## Consequences

- Groups travel with the data, as references other CityGML tools read. citydb-tool 1.4.1
  exports a group as `grp:groupMember/grp:Role` with `grp:role` and an `xlink:href` to each
  member's `gml:id` (its objectid), also after members were edited, added or taken out.
- Editing a feature that belongs to groups gives those groups new versions in the same
  change set: more rows and history entries, in exchange for a model every tool reads alike.
- A member that ends (merged into another, ADR-0018) stays referenced at its last row, which
  an export leaves out; taking it out of the group is up to the person.
- A group's `class`, `function` and `usage` in the editor, and its parent (`grp:parent`), are
  not built yet.
- The same rule serves every `relates` reference, not only groups.
