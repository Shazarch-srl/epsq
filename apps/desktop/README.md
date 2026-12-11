# apps/desktop

EPSq Desktop's shell (Electron, [ADR-0030](../../docs/adr/0030-run-editor-server-and-postgresql-on-the-workstation.md),
roadmap [R12](../../docs/product/roadmap.md#r12--epsq-desktop-v01)). It opens on the start
screen: make a local project, connect to a 3DCityDB, or reopen a saved one. File › Open… (⌘O)
comes back to it; the open project stays open until another one opens.

```bash
pnpm --filter @epsq/desktop start
```

`start` builds the editor, then runs Electron, which downloads its binary on first use.

Local projects live in a PostgreSQL with PostGIS on this computer, the local server. The
first New local project opens its guided setup: EPSq looks for `psql` where Postgres.app,
the EDB installer, Homebrew and Linux packages put it, signs in as the account the installer
made, checks PostgreSQL 14+, PostGIS 3.2+ and the right to add extensions, and says what to
do for this system when something is missing. It checks again when the window comes back to
the front. The kept server is `local-server.json` in the user's data folder, its password in
`secrets.json`.

3DCityDB's setup scripts ship with the installer (roadmap R12, Release); until then name
the folder that holds `create-db.sql`:

```bash
EPSQ_CITYDB_SCRIPTS=/path/to/3dcitydb/postgresql/sql-scripts pnpm --filter @epsq/desktop start
```

`docker cp epsq-dev-db-1:/3dcitydb/. <folder>` copies them from the development stack's
image. Without them, New local project says why it is off. To try the setup without
installing PostgreSQL, the advanced section takes another port, such as the development
stack's 54320.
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
- `src/local-setup.ts` finds and checks the local server for the guided setup;
  `src/local-instance.ts` prepares local projects (`prepareProject` in `@epsq/db`) on it
  and searches projected CRSs in its `epsq_catalog` database; `src/account.ts` reads the account's full name, the default
  name for a local project's approvals.

A connection to a host other than this computer requires TLS with a certificate that
matches the host (`PGSSLMODE=verify-full`).

Not here yet: 3DCityDB's scripts in the build, backup and restore, Settings, packaging and signing.
The roadmap lists them.
