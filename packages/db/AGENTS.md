# packages/db

Access to 3DCityDB v5 and the `epsq` ledger schema.

- Migrations in `migrations/` are numbered, forward-only and never edited after merge.
  They must only touch the `epsq` schema (ADR-0001).
- All reads of current data go through one function that applies
  `termination_date IS NULL` (ADR-0003).
- Writes to `citydb` happen only when committing a change set, in a single transaction that
  also writes the ledger.
- Ledger invariants are tested in `src/ledger.test.ts` on PGlite (PostgreSQL in WASM, no Docker).
  Every new trigger or constraint gets a test there, including the rejected case.
- Tests that need the `citydb` schema are named `*.db.test.ts`, run against the dev stack with
  `pnpm test:db`, and are skipped by `pnpm check` when no `PG*` variables are set. Each test
  runs in a transaction that is rolled back. With `PGHOST` set, `vitest.config.ts` runs the
  files one at a time: they write the same rows, so side by side they would block each other.
- `citydb/` holds 3DCityDB's setup scripts as its release publishes them, at the one version
  the repository uses. Never edit them; change the version as `citydb/README.md` says.
