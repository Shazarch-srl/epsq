# Developing EPSq and connecting databases

People use EPSq Desktop, which starts its own server and needs no Docker
([ADR-0034](../adr/0034-epsq-is-a-desktop-application-its-server-is-the-engine.md)). This page
is for those who develop EPSq, and for the administrator of a 3DCityDB people connect to.

There are two ways to run EPSq from the repository:

- `pnpm dev:desktop` opens the desktop app on the editor's sources: a change to the editor
  shows at once, and one to the shell or the server at the next start. It needs a database to
  open, such as the development stack's on port 54320.
- `pnpm docker:dev` starts the development stack: a 3DCityDB, and the same server and editor
  for a browser, each reloading on changes.

## The development stack

`compose-dev.yaml` (project `epsq-dev`) takes its settings from `.env.dev`, which is not
committed; copy `.env.dev.example` to start. `pnpm docker:dev` starts it and
`pnpm docker:dev:down` stops it. It publishes the database on 54320, the server on 4310 and the
editor on 4300, on this computer only.

| Service   | Image                       | Role                                                                        |
| --------- | --------------------------- | --------------------------------------------------------------------------- |
| `db`      | `3dcitydb/3dcitydb-pg` (v5) | PostgreSQL/PostGIS with the `citydb` schema. Data in volume `db-data`.      |
| `migrate` | `Dockerfile`                | One-shot: applies the migrations (`packages/db/scripts/migrate.ts`), exits. |
| `deps`    | `Dockerfile`                | One-shot: installs workspace dependencies into the `node-modules` volume.   |
| `server`  | `Dockerfile`                | HTTP API and MCP (`/mcp`). Starts after migrations succeed.                 |
| `web`     | `Dockerfile`                | The editor, served by Vite.                                                 |

The editor always calls the API under `/api/`. Vite's proxy strips the prefix here and the
shell does in the desktop, so client code is identical in both.

On macOS, file events through the bind mount are sometimes lost and the dev `server` keeps
running old code. If an API answer contradicts the source, restart it:
`docker compose -f compose-dev.yaml --env-file .env.dev restart server`.

`pnpm check` skips the tests that need a database. `pnpm test:db` runs them on this stack, whose
database must hold the [Berlin tile](../../cases/berlin-mitte/README.md#the-model): some read
its features. Every test is rolled back.

## Importing data

A CityGML 3.0 file of up to 500 features can be [imported in the editor](imports.md#citygml-30),
as a draft with its source. Load larger models and earlier versions of CityGML into the dev
database with citydb-tool on the stack's network:

```bash
docker run --rm --network epsq-dev_default -v /path/to/data:/data:ro \
  3dcitydb/citydb-tool:2.0.0 import citygml -H db -d epsq -u epsq -p epsq-dev-only /data/file.gml
```

citydb-tool stores coordinates in the database SRID (`EPSQ_SRID`) without reprojecting them
from the file's CRS in our test, so import data that is already in that CRS.

## Who is editing

The server works for one person, named when it starts. Without a name it is read-only.

- The desktop starts it with `EPSQ_PERSON`, the name the project records for approvals
  (ADR-0031), and `EPSQ_ACCESS_TOKEN`, a secret made at each start. Every request must then
  carry `Authorization: Bearer <secret>`. The server refuses to start with `EPSQ_PERSON` but no
  secret. With `PORT=0` it takes a free port and logs it.
- In development `EPSQ_DEV_PERSON` in `.env.dev` names one, and every request acts as them.

The server therefore listens on 127.0.0.1. `EPSQ_HOST` changes that only inside the development
container, whose ports Compose publishes on 127.0.0.1. Never put it on a network: anyone who
reached it could edit.

## Connecting to an existing 3DCityDB

EPSq works on a 3DCityDB v5 that already holds an institution's model. Several people can work
on it, each from EPSq Desktop with the database role its administrator gives them: **Connect to a
3DCityDB** on the start screen. A server run by hand takes the same details from the standard
`PG*` variables. At start the server reads what its database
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
`profiles/`. In development `EPSQ_PROFILE` names it as the server sees it, a file of the
repository (e.g. `/app/profiles/example-lod2.json`). EPSq Desktop has no setting for it yet: only
its Berlin Mitte example has a profile. Without one, the project requires nothing beyond the
schema and binds no code lists. The server checks the profile against the database's registry at start
and refuses to start with one that names unknown classes, properties or code lists. Restart the
server after changing the file. A code list the profile names that 3DCityDB does not ship is
registered first with
`pnpm --filter @epsq/db register-codelist` (docs/architecture/schema-registry.md, "Code
spaces").

## Onboarding case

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

## Language model (optional)

The editor's Assistant panel (also ⌘K, Ask EPSq) sends what you write to a language model, which
works with the same tools as MCP clients and can only prepare drafts (ADR-0007, ADR-0014).

In EPSq Desktop, open **Settings…** (⌘, on macOS, Ctrl+, on Windows) and set up the language
model: Anthropic, OpenAI, or a server compatible with OpenAI's Chat Completions, such as Ollama
or vLLM, at its address. EPSq asks the model for one word before saving it. The model is the
same for every project, its key is kept in the system keychain, and the open project uses it at
once.

A server run for development reads the same settings from its environment:

| Variable            | Meaning                                                                          |
| ------------------- | -------------------------------------------------------------------------------- |
| `EPSQ_LLM_PROVIDER` | `anthropic`, `openai`, or the name a compatible server is recorded under         |
| `EPSQ_LLM_MODEL`    | The exact model id, recorded with every operation the model prepares             |
| `EPSQ_LLM_API_KEY`  | The provider's key (not needed by most local servers); never logged              |
| `EPSQ_LLM_BASE_URL` | A compatible server's address, e.g. `http://localhost:11434/v1`; required for it |

Set them in `.env.dev` (not committed), which `pnpm docker:dev` passes to the server, or export
them in the shell that starts `pnpm dev:server`. Never put a key in a template. When something is
missing the server still starts, and the Assistant panel says what. With the same variables,
`node apps/server/scripts/check-model.ts` asks the model for one word and prints whether it can be
used.

Instructions, photos attached to them, the tool results and the model's answers go to that
provider: choose one the project's data may be sent to. Photos need a model that reads images.
A photo that doors and windows are read from, or that becomes a texture, is also stored in the
project's database, on its wall.

## Context tiles (optional)

The viewport shows editable features as meshes and, around them, a 3D Tiles tileset as
read-only context (ADR-0009). The server serves a tileset directory under `/tiles` when
`EPSQ_TILES_DIR` names it; without it the viewport shows only the editable area. Tiles are a
derived product: generate them with pg2b3dm from a current-only view as in
`spikes/renderer/README.md`, then start the dev stack with the directory inside the repo mount:

```bash
EPSQ_TILES_DIR=/app/spikes/renderer/tiles pnpm docker:dev
```

Tiles go stale after commits until they are rebuilt (ADR-0003); the viewport hides the
features it shows as editable, so edited ones never appear twice. Tiling and rebuilds are
not automated yet.

## Notes

- `EPSQ_SRID` is fixed when the database volume is first created. Changing it later requires
  a new volume (or 3DCityDB's SRID change function), not just a new value.
- Backups: EPSq Desktop backs up its local projects. For any other database use `pg_dump`; the
  ledger (`epsq` schema) and the model (`citydb` schema) must be backed up together.
