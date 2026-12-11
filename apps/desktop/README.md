# apps/desktop

EPSq Desktop's shell (Electron, [ADR-0030](../../docs/adr/0030-run-editor-server-and-postgresql-on-the-workstation.md),
roadmap [R12](../../docs/product/roadmap.md#r12--epsq-desktop-v01)). It opens on the start
screen: make a local project, connect to a 3DCityDB, or reopen a saved one. File › Open… (⌘O)
comes back to it; the open project stays open until another one opens.

```bash
pnpm --filter @epsq/desktop start
```

`start` builds the editor, then runs Electron, which downloads its binary on first use.

EPSq's own PostgreSQL is not part of this build yet. To make local projects, stand one in
with three variables, for example the development stack's database:

```bash
EPSQ_LOCAL_INSTANCE=postgres://epsq:epsq-dev-only@localhost:54320/epsq \
EPSQ_CITYDB_SCRIPTS=/path/to/3dcitydb/postgresql/sql-scripts \
EPSQ_PSQL=/opt/homebrew/opt/libpq@17/bin/psql \
  pnpm --filter @epsq/desktop start
```

`EPSQ_LOCAL_INSTANCE` is the owner's URL on a database of the instance that has PostGIS (the
CRS search reads its `spatial_ref_sys`); `EPSQ_CITYDB_SCRIPTS` holds 3DCityDB's
`create-db.sql` (`docker cp epsq-dev-db-1:/3dcitydb/. <folder>` copies them from the stack's
image); `EPSQ_PSQL` is a `psql` 17. Without them, New local project says why it is off.
`EPSQ_LLM_*` variables reach every server, for the command bar.

- `src/main.ts` wires the window, the menu, the shell's origins and the bridge.
- `src/app-origin.ts` serves the start screen on `epsq://start` and the editor on
  `epsq://<project id>`, and forwards the open project's `/api/…` to its server with its
  secret.
- `src/bridge.ts` answers the start screen (`window.epsqDesktop`, typed in
  `apps/web/src/desktop-types.ts`), only to `epsq://start`, checking what the page sends;
  `src/preload.cjs` exposes it.
- `src/open-project.ts` starts a project's server (`src/server-process.ts`) with a new
  secret and the project's person (`EPSQ_PERSON`, [ADR-0031](../../docs/adr/0031-on-the-desktop-the-workstation-names-the-person.md)),
  and stops the previous one only once it listens.
- `src/projects.ts` is the saved list and what reaches a server; `src/project-store.ts`
  keeps it in `projects.json` in the user's data folder and the passwords apart in
  `secrets.json`, encrypted with the system keychain (`safeStorage`).
- `src/local-instance.ts` prepares local projects (`prepareProject` in `@epsq/db`) and
  searches projected CRSs; `src/account.ts` reads the account's full name, the default
  name for a local project's approvals.

A connection to a host other than this computer requires TLS with a certificate that
matches the host (`PGSSLMODE=verify-full`).

Not here yet: the private PostgreSQL, backup and restore, Settings, packaging and signing.
The roadmap lists them.
