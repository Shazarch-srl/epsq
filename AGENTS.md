# AGENTS.md

Instructions for coding agents (Codex, Claude Code, Cursor, …) and humans. This file is
canonical; `CLAUDE.md` only imports it. Folders may add a short `AGENTS.md` with local rules;
the closest one wins on conflicts.

## What EPSq is

A native editor for **CityGML 3.0** city models stored in **3DCityDB v5**. The database is the model;
EPSq lets people create and edit features with the right CityGML classes, keeps every change
traceable to sources, people and processes, and validates continuously.

Read before non-trivial work: `docs/product/principles.md`, `docs/architecture/overview.md`,
and the ADRs in `docs/adr/` that touch your area.

## Repository map

| Path                   | What lives there                                                       | May depend on                      |
| ---------------------- | ---------------------------------------------------------------------- | ---------------------------------- |
| `packages/schema`      | Registry of CityGML classes/types built from 3DCityDB metadata         | —                                  |
| `packages/geometry`    | Constrained geometry kernel (planar polygons, solids, roofs, openings) | —                                  |
| `packages/core`        | Domain: features, operations, change sets, provenance                  | schema, geometry                   |
| `packages/validation`  | Rules (geometry, semantic, completeness, provenance) and profiles      | schema, geometry, core             |
| `packages/db`          | 3DCityDB v5 access + `epsq` ledger migrations                          | schema, geometry, core             |
| `apps/server`          | HTTP API and MCP server (LLM tools)                                    | all packages                       |
| `apps/web`             | The editor UI                                                          | schema, geometry, core, validation |
| `integrations/blender` | Blender add-on (Python) that exports import packages                   | —                                  |
| `profiles/`            | Completeness profiles: project data the server reads (ADR-0013)        | —                                  |
| `spikes/`              | Throwaway experiments backing an ADR; nothing imports them             | any package                        |
| `docs/`                | Product, UX, architecture, ADRs, glossary                              | —                                  |

Packages are pure (no I/O, no globals, no clock: pass `now` in). Side effects live in
`packages/db` and `apps/*`. Never import from an app into a package.

## Commands

```bash
corepack enable && pnpm install   # once
pnpm check                        # lint + typecheck + tests — must pass before you finish
pnpm test                         # tests only (vitest)
pnpm format                       # apply formatting
pnpm docker:dev                   # full dev stack in Docker (db, migrate, server, web) — .env.dev
pnpm db:migrate                   # apply pending migrations to the dev database
pnpm dev:web | pnpm dev:server    # run an app on the host instead
pnpm exchange --edits             # every editing function exported and read back (ADR-0023)
```

`compose-dev.yaml` + `.env.dev` (copied from `.env.dev.example`) are for development; `compose.yaml` + `.env` are production.
Never point a dev command at `.env`, and never commit `.env`.

## Non-negotiable invariants

1. **3DCityDB is the system of record** (ADR-0001). Never fork or alter the `citydb` schema.
2. **No hard-coded CityGML classes/properties** outside geometry tools (ADR-0002). Read them
   from the registry. If you are typing `"bldg:` in UI or validation code, stop.
3. **No in-place UPDATE or DELETE of committed features** (ADR-0003). Changes go through
   change sets; old versions are terminated.
4. **Every mutation is a domain operation** in `@epsq/core`, recorded in a change set with an
   agent and at least one source (ADR-0004).
5. **Agents propose, people commit** (ADR-0007). No code path lets an LLM or script commit.
6. **Geometry is created already classified and valid** (ADR-0006).

Changing an invariant requires a new ADR, accepted by a maintainer, in the same PR.

## How to write code here

- Less is more: the smallest change that fully solves the problem. No speculative
  abstractions, no unnecessary options, no dead code, no commented-out code.
- TypeScript strict. No `any`, no non-null `!` without a comment saying why it is safe.
- Name things with the domain vocabulary (`docs/glossary.md`). CityGML names in data, plain
  language in UI labels.
- Expected failures (invalid input, rule violations) are returned as values (`Result`);
  `throw` only for programmer errors.
- Comments explain _why_, not _what_. Public functions get a one-line doc comment.
- Tests sit next to code (`*.test.ts`). Every domain invariant and every validation rule has
  tests, including the failing case. Tests are deterministic (no real clock, no network).
- New runtime dependency? Justify it in the PR. Architectural ones need an ADR.
- UI work follows `docs/ux/guidelines.md`, including "A professional tool, kept minimal":
  tools visible in the tool bar with an icon from `apps/web/src/icons.tsx`, a name and a
  shortcut; classes manageable as layers; attributes grouped as a schema; help one click away
  from where the person is; advanced options nested. Minimalism and clarity decide ties.
  Use design tokens; never raw colours or spacing.
- Every user-visible load or wait uses the shared activity monitor in the viewport. Keep
  the last usable content or the current sketch visible until its replacement is ready,
  and handle success, failure and cancellation. See the States section of the UX guidelines.

## Documentation is part of the change

- Update the docs your change makes untrue, in the same PR.
- New domain term → `docs/glossary.md`. New decision → ADR from `docs/adr/0000-template.md`.
- Cite the spec when implementing CityGML semantics (OGC 20-010 section, or 3DCityDB docs URL).
  The key references are listed in `docs/README.md`.

## Be proactive, within limits

- If you notice a bug, a doc/code contradiction or a missing test near your change, fix it if
  it is small and in scope; otherwise list it under "Follow-ups" in the PR description.
- If a requirement is ambiguous **in CityGML semantics**, do not guess: state the options with
  spec references and ask.
- Prefer deleting code to adding it when both solve the problem.

## Definition of done

- [ ] `pnpm check` passes.
- [ ] Invariants above still hold; tests cover new behaviour and its failure cases.
- [ ] Docs, glossary and ADRs updated where affected.
- [ ] UI changes: checked against `docs/ux/guidelines.md` (states, keyboard and shortcuts,
      labels, icons, help, a11y), in light and dark themes.
- [ ] New or changed waits: checked with a slow response and with failure or cancellation.
- [ ] PR description says what changed, why, how it was verified, and follow-ups.
