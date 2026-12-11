# @epsq/db

Database access for 3DCityDB v5 and the `epsq` ledger schema.

- `migrations/` — forward-only SQL, applied in name order by `src/migrations.ts`, each once,
  tracked in `epsq.schema_migration`. The `migrate` service runs `scripts/migrate.ts` in both
  compose stacks; `pnpm db:migrate` runs it on demand in development.
- `src/database-facts.ts` — PostGIS and the 3DCityDB version and schema, read from the catalog
  before anything opens a database; the server's connection check builds on it.
- `src/grants.ts` — the reader and editor grants of the deployment guide, as code.
- `src/project.ts` — prepares a local project (R12): a database with PostGIS, 3DCityDB set up
  by its own script through `psql`, the ledger, and a worker role with the editor grants. A
  failed step drops what it made. `src/project.db.test.ts` says how to run it with the scripts.
- `src/ledger.test.ts` — runs the migrations on PGlite and checks every ledger invariant.
- `src/metadata.ts` — reads 3DCityDB metadata and builds the schema registry.
- `src/access.ts` — what the connecting role may do: edit, or read with or without the ledger.
- `src/features.ts` — read-only queries on current feature versions (`termination_date is
  null`) and the SQL fragments the other readers share: counts by class, lists, one feature
  with properties, references and provenance. Beside it, `src/find-features.ts` finds and
  selects, `src/requirements.ts` counts what the profile asks (completeness),
  `src/attributes.ts` lists the attributes in use and `src/surfaces.ts` reads one feature's
  surfaces and shell. Each uses an index 3DCityDB provides; none reads every feature for a
  page. `src/scale.db.test.ts` checks them with a million synthetic buildings in a
  rolled-back transaction: `SCALE_N=1000000 pnpm test:db scale` (about 80 s).
- `src/meshes.ts` — geometry of current top-level features in an area, as a mesh batch.
- `src/interpret.ts` — pure: PROPERTY rows → display values via the registry.
- `src/commit.ts` — the only writer to `citydb`: copies each edited feature tree as a new
  version, applies the edits, terminates the old rows and records the ledger (ADR-0010).
  Tested on the dev stack by `src/commit.db.test.ts` (`pnpm test:db`).
- `src/textures.ts` — in the commit: lays a rectified facade image on a surface as a CityGML
  texture of the top-level feature's appearance, and gives the rings the commit writes anew
  the textures they had, through each texture's affine map (ADR-0025).
- `scripts/export-metadata.ts` — regenerates the registry fixture (`pnpm --filter @epsq/db fixture`).
