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
| `packages/citygml`     | Reader of CityGML 3.0 files into feature trees and values (ADR-0038)   | schema, geometry, core             |
| `packages/validation`  | Rules (geometry, semantic, completeness, provenance) and profiles      | schema, geometry, core             |
| `packages/db`          | 3DCityDB v5 access, its setup scripts + `epsq` ledger migrations       | schema, geometry, core             |
| `apps/server`          | The engine: HTTP API and MCP server (LLM tools)                        | all packages                       |
| `apps/web`             | The editor UI                                                          | schema, geometry, core, validation |
| `apps/desktop`         | Electron shell: runs the server and shows the editor (ADR-0030)        | runs apps/server and apps/web      |
| `integrations/blender` | Blender add-on (Python) that exports import packages                   | —                                  |
| `profiles/`            | Completeness profiles: project data the server reads (ADR-0013)        | —                                  |
| `cases/`               | Real models: the tutorial, compatibility checks, val3dity comparison   | apps/server scripts                |
| `scripts/`             | Repository checks run by `pnpm check` (module size)                    | —                                  |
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
pnpm dev:desktop                  # EPSq Desktop on the editor's sources, reloading as you edit
pnpm exchange --edits             # every editing function exported and read back (ADR-0023)
```

EPSq is a desktop application and its server is the engine inside it (ADR-0034): a feature is
done when it works in EPSq Desktop. `compose-dev.yaml` + `.env.dev` (copied from
`.env.dev.example`) are for development only. Never commit `.env.dev` or any other
`.env` file: they may hold keys.

The development database is disposable: discard its leftover change sets (the editor's
Discard, `POST /change-sets/:id/reject`) when they get in a test's way. The Berlin case
database (`epsq-case`, `pnpm case:load`) is what the tutorial ships with: do not edit it by
hand, and before writing to it keep a dump to restore.

In the editor, an editing tool is one module named for it, its hook and its panel
(`split.tsx`, `openings.tsx`, `surface-classes.tsx`), with its pure logic in a package; what
draws in the 3D view lives in `apps/web/src/viewport/`, one module per overlay or concern
(`guide-overlay.ts`, `feature-outline.ts`), wired into `three-viewport.ts`.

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
- Write for every model, not the one at hand. EPSq opens the CityGML models that already
  exist, each with its own classes, code lists, CRS and habits. The Berlin case (`cases/`)
  is a test bed, not the target. What holds for one dataset belongs in its profile or its
  case, not in code: its codes, its CRS, bridges stored as buildings, a tolerance measured
  on its terrain. Code reads such things from the registry, the profile or the data. When a
  case shows a problem, solve the general one and keep the case as one test among others.
- Name things with the domain vocabulary (`docs/glossary.md`). CityGML names in data, plain
  language in UI labels.
- Expected failures (invalid input, rule violations) are returned as values (`Result`) that
  say why; `throw` only for programmer errors. A check that can refuse never answers with a
  bare `undefined` or `false` for its caller to explain.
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

## Keeping the code clean

The project grows one feature at a time. It stays workable only if every change leaves the
code it touches at least as clear as it found it.

- **One place for each behaviour.** Domain behaviour lives once, in a package, and every
  entry point (editor tool, HTTP handler, MCP tool, script) calls it, so the editor and the
  LLM tools cannot drift apart. Before writing logic in an app, look for it in the packages.
  If your change would make a second copy, move the first one into the package and reuse it.
  Share the decision, not the shape: when two functions read different data for different
  jobs, extract the rule they have in common (a check and its message) rather than merge
  them. A shared function speaks for all its callers; its messages never name one tool.
- **Extend before adding.** Search for the concept (a helper, a type, a message, a hook)
  before writing a new one. Prefer extending what exists to a parallel path that does almost
  the same thing. One-liners count: a rounding, a unit format, a message join has one home
  (`toCentimetre` in `@epsq/geometry`, `problemText` in `agent/tool.ts`, `metresText` in
  `apps/web/src/tool-inputs.ts`), not a copy at the foot of each module.
- **Small, focused units.** A function does one thing you can name without "and"; past about
  60 lines of logic (a component's markup does not count) it is usually two. A module holds
  one concept; past about 600 lines, or when it mixes concerns (state, geometry, layout,
  network), split it along the concern in the same change or list the split under Follow-ups.
  A file already past that size does not grow: a new concern gets its own module.
  `pnpm check` enforces both (`scripts/module-size.ts`; the files past 600 lines and their
  sizes are in `scripts/module-size.json`, lowered whenever a split shrinks one).
- **Interfaces that are hard to misuse.** Exported functions take few parameters (an options
  object past three), say what they return in their doc comment, and encode required data in
  their types rather than in runtime checks. No boolean flag that switches a function between
  two behaviours: write two functions. One name per concept across packages and UI code.
- **No silent fallbacks.** Do not hide a state that cannot happen behind `?? default`, an
  empty `catch` or a guessed value: make the types rule it out, or throw as a programmer
  error. A state that can happen is handled on purpose, with a message a person can act on.
- **State in one place.** In the editor, derive values from the state that owns them
  (`useMemo`) instead of copying them into new state, and read the open change set through
  the shared helpers in `@epsq/core` (`collectReshapes`, `collectSplits`…) instead of
  scanning its operations again.
- **Tests read as the specification.** A test name states one behaviour in plain words, and
  the failing case has its own test. Build fixtures with the real tools when they exist, not
  with hand-made trees that can drift from what the tools make.
- **Finish by reading your diff.** Before `pnpm check`, read the whole diff as a reviewer
  would: remove leftovers, unused exports and debug code, check names and comments, and make
  sure the docs describe what the code now does.

## Working alongside other agents

- Agents working at the same time each use their own git worktree. Two agents never edit the
  same checkout: one's `pnpm check`, formatting or commit would take in the other's half-done
  work.
- Commit what you changed, by path (`git add <files>`), never `git add -A` in a tree you
  share, and read `git status` first: changes you did not make are someone else's.

## Documentation is part of the change

- Update the docs your change makes untrue, in the same PR.
- New domain term → `docs/glossary.md`. New decision → ADR from `docs/adr/0000-template.md`.
- Cite the spec when implementing CityGML semantics (OGC 20-010 section, or 3DCityDB docs URL).
  The key references are listed in `docs/README.md`.

## Keep licences and notices current

- In the same PR that adds, updates, replaces or removes a dependency or third-party asset,
  update [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Review transitive changes in the
  lockfile and changes to container images, bundled code, icons, datasets and fixtures. Review
  the notices again when a build or release changes what EPSq ships.
- Record the exact version or source revision, provenance, applicable licence and required
  notices using the upstream materials for that version. Record unresolved terms and exclude
  the affected material from the distribution until the terms are established.
- Regenerate affected licence reports and verify that the actual release artifacts carry the
  required licence texts, notices and attributions. Keep EPSq's [Apache-2.0 licence](LICENSE)
  and the Blender add-on's [GPL-3.0-or-later licence](integrations/blender/epsq_export/LICENSE)
  separate.

## GitHub presentation

- In the same change, update the root README when a capability, supported format, setup step
  or project status changes. Check claims against the implementation and verified workflows.
  Keep planned work in the roadmap and link to it for limits and details.
- Refresh the gallery when the featured workflow or interface changes. Use reproducible
  demo data from the [gallery notes](docs/images/README.md), keep captions and alt text
  accurate, and check the rendered layout.

## Be proactive, within limits

- If you notice a bug, a doc/code contradiction or a missing test near your change, fix it if
  it is small and in scope; otherwise list it under "Follow-ups" in the PR description.
- If a requirement is ambiguous **in CityGML semantics**, do not guess: state the options with
  spec references and ask.
- Prefer deleting code to adding it when both solve the problem.
- Keep EPSq's agent (the Assistant and the MCP tools) as capable as the editor (ADR-0036).
  When your change adds an editing tool, a reading or check, or an editor action, give the
  agent the same capability in the same change, as
  [Keeping the agent current](docs/architecture/llm-tools.md#keeping-the-agent-current) says;
  if it does not fit, list it under Follow-ups. Whenever your work touches the agent
  (`apps/server/src/agent/`, the Assistant), first compare the editor's tools with the
  agent's and close the gaps, or list them.

## Definition of done

- [ ] `pnpm check` passes, and you have read your own diff ("Keeping the code clean").
- [ ] Invariants above still hold; tests cover new behaviour and its failure cases.
- [ ] A new editing tool, reading or editor action is the agent's too, or a Follow-up says
      why not.
- [ ] Docs, glossary and ADRs updated where affected.
- [ ] Licence inventory and notices updated for affected dependencies, assets and distributions.
- [ ] UI changes: tried in the running editor and checked against `docs/ux/guidelines.md`
      (clarity, states, keyboard and shortcuts, labels, icons, help, a11y), in light and
      dark themes.
- [ ] New or changed waits: checked with a slow response and with failure or cancellation.
- [ ] PR description says what changed, why, how it was verified, and follow-ups.
