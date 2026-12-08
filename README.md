# EPSq

_Effigies Parvae Simulacraque_ — CityGML editor

A native editor for CityGML city models stored in **3DCityDB v5** — class-first modelling,
continuous validation, and a provenance record for every change.

> Status: foundations (M0). See [docs/product/roadmap.md](docs/product/roadmap.md).

## Why

City models are built for years from many sources. EPSq edits them where they live — in the
database — with the CityGML classes as the modelling vocabulary, and keeps track of who changed
what, why, and from which source. Start with [docs/product/vision.md](docs/product/vision.md).

## Quick start

Everything runs in Docker; only Node 22 + corepack are needed on the host for `pnpm check`.

```bash
corepack enable && pnpm install
pnpm check          # lint, typecheck, tests
cp .env.dev.example .env.dev   # once; .env.dev is not committed
pnpm docker:dev     # 3DCityDB v5 + migrations + server + editor, with live reload (.env.dev)
```

Editor on <http://localhost:4300>, API on <http://localhost:4310>, database on
`localhost:54320`. Production: copy `.env.example` to `.env`, fill it in, then
`pnpm docker:prod`. Details in [docs/architecture/deployment.md](docs/architecture/deployment.md).

To learn EPSq on a real model, follow the Berlin Mitte case: a square kilometre of Berlin's
LoD 2 buildings, a survey to bring into it, and a guided assignment, in a stack of its own
(`pnpm case:load`, `pnpm case:up`). Start at
[docs/tutorial/berlin-mitte.md](docs/tutorial/berlin-mitte.md).

When drawing a footprint, use P to add an alignment guide at a measured offset. Guides
follow visible terrain and show where a snapped corner will land on the drawing plane.
[See an example on the Berlin Mitte DGM1](docs/images/05-draw-from-survey.webp).
Add a building part by snapping its first side to an existing base edge.

## Repository

`packages/` pure libraries (schema registry, geometry, domain core, validation, db access) ·
`apps/` server and web editor · `integrations/blender` Blender add-on · `docs/` everything
else. Contributors and coding agents: read [AGENTS.md](AGENTS.md).
