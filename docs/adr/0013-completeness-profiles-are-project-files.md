# ADR-0013: Keep the completeness profile in a project file the server checks at start

- Status: Proposed
- Date: 2026-12-04

## Context

"Complete" depends on the project (docs/architecture/validation.md): a municipal LoD 2 model
needs a function and a roof type on every building, a planning model may need neither. The
schema cannot say this. 3DCityDB has no place for it either, and nothing in its metadata says
which code list a property's codes come from: AdV data (Berlin, Bavaria) carries codes such as
`31001_1010` with no code space at all (docs/architecture/schema-registry.md, "Code spaces").

The requirements must be data, not code (ADR-0002), reviewable and versioned like the rest of
a project, and the same for every person editing the model.

## Decision

- A project's **profile** is one JSON file (`profiles/` in the repository; any path the
  server can read in a deployment) named by `GROMA_PROFILE`. Without it the profile is empty:
  nothing is required beyond the schema.
- The profile has an `id`, a whole-number `version` and a `title`, and three optional parts:
  - `required`: per class, the properties every current feature of that class or of a
    subclass must have (as top-level properties);
  - `codeLists`: per property, the registered code list (CODELIST url) its codes without a
    code space come from;
  - `blocking`: rule ids whose findings block a commit although they are warnings.
- The server checks the profile against the registry at start and refuses to start when it
  names an unknown class, property or code list, so a profile never silently checks nothing.
- `completeness.required-property` (warning) runs on every feature a change set creates or
  edits, as the change set leaves it. Findings record the profile as `id@version`.
  `semantic.codelist-value` (version 2) checks codes without a code space against the
  profile's list; reading a feature resolves their meaning the same way.
- The whole model's completeness is a read-only count per requirement and concrete class
  (`GET /completeness`), not stored findings.

## Consequences

- A project changes its requirements with a reviewed commit to its profile file and a server
  restart; no code changes, no migration.
- Changing the file without bumping `version` makes findings ambiguous; reviewers must check
  the bump.
- Only properties are required for now. Requirements per level of detail, value ranges and
  per-rule tolerances are later additions to the same file.
- One profile per server. Several projects in one database would need profiles chosen per
  change set: a later decision.
