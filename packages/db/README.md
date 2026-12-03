# @groma/db

Database access for 3DCityDB v5 and the `groma` ledger schema.

- `migrations/` — forward-only SQL, applied with `pnpm db:migrate` against the Docker database.
  M0 replaces the shell loop with tracked migrations and adds the TypeScript access layer
  (registry loader from OBJECTCLASS/DATATYPE, current-version reads, commit transaction).
- `src/ledger.test.ts` — runs the migrations on PGlite and checks every ledger invariant.
