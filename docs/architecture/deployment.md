# Running EPSq in Docker

One `Dockerfile` with three targets (`dev`, `server`, `web`) and two compose stacks.

|                 | Development                                      | Production                                        |
| --------------- | ------------------------------------------------ | ------------------------------------------------- |
| Compose file    | `compose-dev.yaml` (project `groma-dev`)         | `compose.yaml` (project `groma`)                  |
| Settings        | `.env.dev` — committed, local-only values        | `.env` — never committed; template `.env.example` |
| Start / stop    | `pnpm docker:dev` / `pnpm docker:dev:down`       | `pnpm docker:prod` / `pnpm docker:prod:down`      |
| Code            | bind-mounted, live reload (Vite, `node --watch`) | baked into images                                 |
| Published ports | db 54320, server 4310, web 4300                  | web only (`GROMA_HTTP_PORT`, default 8080)        |

The two stacks use different project names, so their containers and volumes never mix.

## Services

| Service           | Image                       | Role                                                                          |
| ----------------- | --------------------------- | ----------------------------------------------------------------------------- |
| `db`              | `3dcitydb/3dcitydb-pg` (v5) | PostgreSQL/PostGIS with the `citydb` schema. Data in volume `db-data`.        |
| `migrate`         | same image (for `psql`)     | One-shot: applies `packages/db/migrations` via `migrate.sh`, then exits.      |
| `deps` (dev only) | `dev` target                | One-shot: installs workspace dependencies into the `node-modules` volume.     |
| `server`          | `dev` / `server` target     | HTTP API and MCP (`/mcp`). Starts after migrations succeed.                   |
| `web`             | `dev` / `web` target        | Editor. In production nginx serves the build and proxies `/api/` to `server`. |

The editor always calls the API under `/api/`: Vite's proxy (dev) and nginx (prod) strip the
prefix, so client code is identical in both.

## Importing data (development)

Load CityGML into the dev database with citydb-tool on the stack's network:

```bash
docker run --rm --network groma-dev_default -v /path/to/data:/data:ro \
  3dcitydb/citydb-tool:1.4.1 import citygml -H db -d groma -u groma -p groma-dev-only /data/file.gml
```

citydb-tool stores coordinates in the database SRID (`GROMA_SRID`) without reprojecting them
from the file's CRS in our test, so import data that is already in that CRS.

## Who is editing

Writes need an identified person (ADR-0011). In development `GROMA_DEV_PERSON` in `.env.dev`
names one. In production put an authenticating proxy (OIDC, e.g. oauth2-proxy or your SSO) in
front of the `web` service and set `GROMA_AUTH_HEADER` to the header in which it passes the
signed-in name. The proxy must overwrite that header on every request; without
`GROMA_AUTH_HEADER` the editor is read-only.

## Completeness profile

What the project requires of its model beyond the schema (ADR-0013) lives in a JSON file in
`profiles/`. `GROMA_PROFILE` names it as the server sees it: in development
`/app/profiles/example-lod2.json` by default, in production a file mounted at `/profiles`
(e.g. `GROMA_PROFILE=/profiles/municipal.json`). The server checks the profile against the
database's registry at start and refuses to start with one that names unknown classes,
properties or code lists. Restart the server after changing the file.

## Command bar model (optional)

The editor's command bar (⌘K) asks a language model, which works with the same tools as MCP
clients and can only prepare drafts (ADR-0007, ADR-0014). It is off unless configured:

| Variable             | Meaning                                                                |
| -------------------- | ---------------------------------------------------------------------- |
| `GROMA_LLM_PROVIDER` | `anthropic`, `openai`, or a name for an OpenAI-compatible local server |
| `GROMA_LLM_MODEL`    | The exact model id, recorded with every operation the model prepares   |
| `GROMA_LLM_API_KEY`  | The provider's key (not needed by most local servers); never logged    |
| `GROMA_LLM_BASE_URL` | Another endpoint, e.g. `http://ollama:11434/v1` for a local model      |

Instructions, the tool results and the model's answers go to that provider: choose one the
project's data may be sent to.

## Context tiles (optional, development)

The viewport shows editable features as meshes and, around them, a 3D Tiles tileset as
read-only context (ADR-0009). The server serves a tileset directory under `/tiles` when
`GROMA_TILES_DIR` names it; without it the viewport shows only the editable area. Tiles are a
derived product: generate them with pg2b3dm from a current-only view as in
`spikes/renderer/README.md`, then start the dev stack with the directory inside the repo mount:

```bash
GROMA_TILES_DIR=/app/spikes/renderer/tiles pnpm docker:dev
```

Tiles go stale after commits until they are rebuilt (ADR-0003); the viewport hides the
features it shows as editable, so edited ones never appear twice. Production tiling and
rebuilds are not set up yet.

## Notes

- `GROMA_SRID` is fixed when the database volume is first created. Changing it later requires
  a new volume (or 3DCityDB's SRID change function), not just a new value.
- Production secrets live only in `.env` on the host. Images never contain `.env` files
  (`.dockerignore`).
- Backups: dump the `db-data` volume's database with `pg_dump` from the `db` container; the
  ledger (`groma` schema) and the model (`citydb` schema) must be backed up together.
- The project was renamed from Groma to Gromatica, then to EPSq (both 2026-12-04). Names that running
  deployments depend on keep the old spelling so nothing breaks: the `GROMA_*` environment
  variables, the `groma` ledger schema, the database name and user, and the Docker Compose
  project and volume names.
