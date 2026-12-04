# ADR-0005: TypeScript monorepo with pnpm, Biome and Vitest

- Status: Accepted
- Date: 2026-12-03

## Context

The editor is web-first (zero install, multi-user, 3D Tiles context). Domain logic, validation
and geometry must run identically in the browser (instant feedback) and on the server
(authoritative checks before commit). Coding agents work best with one language, one
formatter/linter, one test runner and one command to verify everything.

## Decision

- One TypeScript monorepo: `packages/*` (pure libraries), `apps/*` (server, web),
  `integrations/*` (non-TS clients, e.g. the Blender add-on in Python).
- pnpm workspaces; Node 22+; TypeScript strict; Biome for lint + format; Vitest for tests.
- Internal packages export their TypeScript sources directly (no build step between packages).
- `pnpm check` is the single gate: lint, typecheck, tests. It must stay green on `main`.

## Consequences

- Shared types flow from the database to the UI without duplication.
- Heavy geometry (booleans, straight skeleton) may require WASM libraries; they enter through
  `@gromatica/geometry` only.
