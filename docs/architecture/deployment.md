# Running EPSq in Docker

One `Dockerfile` with three targets (`dev`, `server`, `web`) and two compose stacks.

|                 | Development                                      | Production                                        |
| --------------- | ------------------------------------------------ | ------------------------------------------------- |
| Compose file    | `compose-dev.yaml` (project `epsq-dev`)          | `compose.yaml` (project `epsq`)                   |
| Settings        | `.env.dev` — not committed; `.env.dev.example`   | `.env` — never committed; template `.env.example` |
| Start / stop    | `pnpm docker:dev` / `pnpm docker:dev:down`       | `pnpm docker:prod` / `pnpm docker:prod:down`      |
| Code            | bind-mounted, live reload (Vite, `node --watch`) | baked into images                                 |
| Published ports | db 54320, server 4310, web 4300                  | web only (`EPSQ_HTTP_PORT`, default 8080)         |

The two stacks use different project names, so their containers and volumes never mix.

## Services

| Service           | Image                       | Role                                                                          |
| ----------------- | --------------------------- | ----------------------------------------------------------------------------- |
| `db`              | `3dcitydb/3dcitydb-pg` (v5) | PostgreSQL/PostGIS with the `citydb` schema. Data in volume `db-data`.        |
| `migrate`         | `dev` / `server` target     | One-shot: applies the migrations (`packages/db/scripts/migrate.ts`), exits.   |
| `deps` (dev only) | `dev` target                | One-shot: installs workspace dependencies into the `node-modules` volume.     |
| `server`          | `dev` / `server` target     | HTTP API and MCP (`/mcp`). Starts after migrations succeed.                   |
| `web`             | `dev` / `web` target        | Editor. In production nginx serves the build and proxies `/api/` to `server`. |

The editor always calls the API under `/api/`: Vite's proxy (dev) and nginx (prod) strip the
prefix, so client code is identical in both.

On macOS, file events through the bind mount are sometimes lost and the dev `server` keeps
running old code (seen 2026-12-04: a change to `apps/server/src` was not picked up, and
touching the file did not help). If an API answer contradicts the source, restart it:
`docker compose -f compose-dev.yaml --env-file .env.dev restart server`.

## Importing data (development)

Load CityGML into the dev database with citydb-tool on the stack's network:

```bash
docker run --rm --network epsq-dev_default -v /path/to/data:/data:ro \
  3dcitydb/citydb-tool:2.0.0 import citygml -H db -d epsq -u epsq -p epsq-dev-only /data/file.gml
```

citydb-tool stores coordinates in the database SRID (`EPSQ_SRID`) without reprojecting them
from the file's CRS in our test, so import data that is already in that CRS.

## Who is editing

Writes need an identified person (ADR-0011). In development `EPSQ_DEV_PERSON` in `.env.dev`
names one. In production put an authenticating proxy (OIDC, e.g. oauth2-proxy or your SSO) in
front of the `web` service and set `EPSQ_AUTH_HEADER` to the header in which it passes the
signed-in name. The proxy must overwrite that header on every request; without
`EPSQ_AUTH_HEADER` the editor is read-only.

The desktop (ADR-0030, ADR-0031) starts its server with `EPSQ_PERSON`, the workstation's
person, and `EPSQ_ACCESS_TOKEN`, a secret made at each launch. Every request must then carry
`Authorization: Bearer <secret>`, and the server listens on 127.0.0.1 only. It refuses to start
with `EPSQ_PERSON` but no secret, or beside `EPSQ_AUTH_HEADER`. With `PORT=0` it takes a free
port and logs it.

## Connecting to an existing 3DCityDB

EPSq works on a 3DCityDB v5 that already holds an institution's model: point the server's
`PG*` variables at it (no `db` service needed). At start the server reads what its database
role may do and logs it (`database role epsq_reader: read-only, because …`); the editor says
the same in the change-set bar. It edits only when the session is read-write, the `epsq`
ledger is there and the role holds every privilege a commit uses; otherwise it is read-only
and browsing, search, history and MCP `find`/`explain` still work. Without the ledger,
versions show without change sets. Privileges are read once: restart after changing grants.
The server does not start on a database without PostGIS, without a 3DCityDB 5 in the `citydb`
schema, or with a profile that does not fit it, and logs why.

Check a candidate before pointing the server at it. With the same `PG*` variables, this reads
what the server reads at start, writes nothing, and prints whether the database is
`unavailable`, `incompatible`, `read-only` or `ready`, with the reason (exit code 0 for the
last two):

```bash
node apps/server/scripts/check-connection.ts [profiles/municipal.json]
```

Create the ledger once with a role that owns or may create schemas
(`node packages/db/scripts/migrate.ts`, with its `PG*` variables), then grant EPSq's roles only what they need:

```sql
-- Readers: browse, search, history.
grant usage on schema citydb, epsq to epsq_reader;
grant select on all tables in schema citydb, epsq to epsq_reader;

-- Editors: also commit change sets. Committing adds rows and terminates old versions
-- (ADR-0003); it never deletes or changes anything else in citydb.
grant usage on schema citydb, epsq to epsq_editor;
grant select on all tables in schema citydb, epsq to epsq_editor;
grant insert on citydb.feature, citydb.property, citydb.geometry_data, citydb.appearance,
  citydb.appear_to_surface_data, citydb.surface_data_mapping, citydb.surface_data,
  citydb.tex_image to epsq_editor;
grant update (termination_date) on citydb.feature to epsq_editor;
grant usage on all sequences in schema citydb to epsq_editor;
grant insert on all tables in schema epsq to epsq_editor;
grant update on epsq.change_set, epsq.finding, epsq.terrain, epsq.map_layer,
  epsq.facade_image to epsq_editor;
```

`packages/db/src/access.db.test.ts` checks that these editor grants are enough and that a
reader is refused. A read replica or `default_transaction_read_only` makes EPSq read-only
whatever the grants, and so does a geographic database CRS (EPSG:6697, 4979): EPSq measures
shapes in metres, so it edits and checks geometry only in a projected CRS
([compatibility](compatibility.md)). The schema must be named `citydb` for now.

To try read-only in development, create the reader in the dev database
(`create role epsq_reader login password 'epsq-reader-dev-only'` plus the reader grants) and
run the server on the host with the `server-read-only` entry of `.claude/launch.json`.

## Completeness profile

What the project requires of its model beyond the schema (ADR-0013) lives in a JSON file in
`profiles/`. `EPSQ_PROFILE` names it as the server sees it: in development a file of the
repository (e.g. `/app/profiles/example-lod2.json`), in production one mounted at `/profiles`
(e.g. `/profiles/municipal.json`). Without it, the project requires nothing beyond the schema
and binds no code lists. The server checks the profile against the database's registry at start
and refuses to start with one that names unknown classes, properties or code lists. Restart the
server after changing the file. A code list the profile names that 3DCityDB does not ship is
registered first with
`pnpm --filter @epsq/db register-codelist` (docs/architecture/schema-registry.md, "Code
spaces").

## Onboarding case (development)

The [Berlin Mitte case](../../cases/berlin-mitte/README.md) runs the development compose
file as project `epsq-case`, using `.env.case`, a separate database volume and ports
54330 (database), 4340 (server) and 4330 (editor). The [tutorial](../tutorial/berlin-mitte.md)
covers loading, running and resetting the case.

`EPSQ_CASE` identifies the case folder inside the server container. The server reads
`case.json` for the title, summary and tutorial path, and runs `check.sql` read-only to report
progress through `GET /case`. The editor shows the case and its progress in the welcome
screen and Getting started only when a case is configured. Where `case.json` also names a
`guide`, a page in the folder's `guide/`, the server serves that folder under `/case/guide/` and
the editor links the page, as EPSq Desktop's example does (ADR-0033).

## Command bar model (optional)

The editor's command bar (⌘K) asks a language model, which works with the same tools as MCP
clients and can only prepare drafts (ADR-0007, ADR-0014). It is off unless configured:

| Variable            | Meaning                                                                |
| ------------------- | ---------------------------------------------------------------------- |
| `EPSQ_LLM_PROVIDER` | `anthropic`, `openai`, or a name for an OpenAI-compatible local server |
| `EPSQ_LLM_MODEL`    | The exact model id, recorded with every operation the model prepares   |
| `EPSQ_LLM_API_KEY`  | The provider's key (not needed by most local servers); never logged    |
| `EPSQ_LLM_BASE_URL` | Another endpoint, e.g. `http://ollama:11434/v1` for a local model      |

Instructions, the tool results and the model's answers go to that provider: choose one the
project's data may be sent to.

In development, set them in `.env.dev` (not committed), which `pnpm docker:dev` passes to the
server, or export them in the shell that starts `pnpm dev:server`. Never put a key in a
template.

## Context tiles (optional, development)

The viewport shows editable features as meshes and, around them, a 3D Tiles tileset as
read-only context (ADR-0009). The server serves a tileset directory under `/tiles` when
`EPSQ_TILES_DIR` names it; without it the viewport shows only the editable area. Tiles are a
derived product: generate them with pg2b3dm from a current-only view as in
`spikes/renderer/README.md`, then start the dev stack with the directory inside the repo mount:

```bash
EPSQ_TILES_DIR=/app/spikes/renderer/tiles pnpm docker:dev
```

Tiles go stale after commits until they are rebuilt (ADR-0003); the viewport hides the
features it shows as editable, so edited ones never appear twice. Production tiling and
rebuilds are not set up yet.

## Notes

- `EPSQ_SRID` is fixed when the database volume is first created. Changing it later requires
  a new volume (or 3DCityDB's SRID change function), not just a new value.
- Production secrets live only in `.env` on the host. Images never contain `.env` files
  (`.dockerignore`).
- Backups: dump the `db-data` volume's database with `pg_dump` from the `db` container; the
  ledger (`epsq` schema) and the model (`citydb` schema) must be backed up together.
- The project was renamed from Groma to Gromatica, then to EPSq (both 2026-12-04). On
  2026-12-07 the remaining names followed: the `EPSQ_*` environment variables, the Compose
  projects `epsq-dev` and `epsq`, the ledger schema `epsq`, and the database name and user
  `epsq`. Features committed before carry `groma:change_set:<uuid>` as lineage; committed
  rows are not rewritten (ADR-0003).
- Upgrading a stack started before 2026-12-07 (production shown; development uses
  `.env.dev`, the projects `groma-dev` and `epsq-dev`, and `pnpm docker:dev`):
  1. In `.env`, rename every `GROMA_` to `EPSQ_`, and set `EPSQ_DB_NAME` and `EPSQ_DB_USER`
     to `epsq`.
  2. Stop the old stack and copy its database volume into the new project's. The old volume
     stays until you remove it.

     ```bash
     docker compose -p groma down
     docker volume create epsq_db-data
     docker run --rm -v groma_db-data:/from -v epsq_db-data:/to --entrypoint sh \
       3dcitydb/3dcitydb-pg:17-3.4-5.2.0 -c 'cp -a /from/. /to/'
     ```

  3. Start the database alone and rename the database and its user. A session cannot rename
     its own user, so a superuser made for the purpose does it and is dropped after; the
     password stays.

     ```bash
     docker compose --env-file .env up -d db
     docker compose --env-file .env exec db psql -U groma -d postgres -c "create role epsq_rename superuser login"
     docker compose --env-file .env exec db psql -U epsq_rename -d postgres -c "alter database groma rename to epsq" -c "alter role groma rename to epsq"
     docker compose --env-file .env exec db psql -U epsq -d epsq -c "drop role epsq_rename"
     ```

  4. Start the stack: `migrate` renames the `groma` ledger schema to `epsq` before any
     migration, and migration `0005` updates the ledger's guard functions.
