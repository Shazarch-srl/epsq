# Groma

A native editor for CityGML city models stored in **3DCityDB v5** — class-first modelling,
continuous validation, and a provenance record for every change.

> Working name. Status: foundations (M0). See [docs/product/roadmap.md](docs/product/roadmap.md).

## Why

City models are built for years from many sources. Groma edits them where they live — in the
database — with the CityGML classes as the modelling vocabulary, and keeps track of who changed
what, why, and from which source. Start with [docs/product/vision.md](docs/product/vision.md).

## Quick start

```bash
corepack enable
pnpm install
pnpm check                 # lint, typecheck, tests
cp .env.example .env
docker compose up -d db    # 3DCityDB v5 on localhost:54320
pnpm db:migrate            # create the groma ledger schema
pnpm dev:web
```

## Repository

`packages/` pure libraries (schema registry, geometry, domain core, validation, db access) ·
`apps/` server and web editor · `integrations/blender` Blender add-on · `docs/` everything
else. Contributors and coding agents: read [AGENTS.md](AGENTS.md).
