# apps/desktop

EPSq Desktop's shell (Electron, [ADR-0030](../../docs/adr/0030-run-editor-server-and-postgresql-on-the-workstation.md),
roadmap [R12](../../docs/product/roadmap.md#r12--epsq-desktop-v01)). It opens on the start
screen: make a local project, connect to a 3DCityDB, explore the Berlin Mitte example, or reopen
a saved project. File › Open… (⌘O), or Open another project… in the editor's command bar,
comes back to it; File › Open Recent opens a saved project from the editor in one step. The open
project stays open until another one opens, and one that will not open leaves it as it was.

```bash
pnpm --filter @epsq/desktop start
```

`start` builds the editor, then runs Electron, which downloads its binary on first use. While
developing, `pnpm dev:desktop` from the repository's root runs the same shell on the editor's
sources through Vite (`scripts/dev.ts`): a change to the editor shows at once. Restart it
after changing the shell or the server.

Settings… (⌘, or Ctrl+,; also on the start screen) opens a window of its own for what holds in
every project: the language model Ask EPSq uses. It is kept in `language-model.json` in the
user's data folder, its key in `secrets.json`.

Each saved project has its settings beside it in the list: its name and the name approvals
record, and a saved connection's details and password (checked again when they change). A local project is backed up there to one file, `pg_dump`'s custom
format with the model and its history; Restore a backup… makes such a file a new local
project, with a new database and worker role, on this computer or another.

Remove, beside the settings, takes a project out of the list after a confirmation. For a local
project it deletes the database and its worker role too, for good: without the password EPSq
keeps, nothing could open them again. A connection's database is not touched. The open project
cannot be removed.

Local projects live in a PostgreSQL with PostGIS on this computer, the local server. The
first New local project opens its guided setup: EPSq looks for `psql` where Postgres.app,
the EDB installer, Homebrew and Linux packages put it, signs in as the account the installer
made, checks PostgreSQL 15+, PostGIS 3.3+ and the right to add extensions, and says what to
do for this system when something is missing. It checks again when the window comes back to
the front. The kept server is `local-server.json` in the user's data folder, its password in
`secrets.json`. Whatever needs it later (making, opening, backing up or deleting a local
project) first checks that it answers and, when it is stopped, says how to start it.

3DCityDB's setup scripts come from `packages/db/citydb`. To try the setup without
installing PostgreSQL, the advanced section takes another port, such as the development
stack's 54320.
[`AGENTS.md`](AGENTS.md) lists what to check before a release.

- `src/main.ts` wires the window, the menu, the shell's origins and the bridge, and finds the
  server and the editor beside its bundle or in the repository.
- `src/app-origin.ts` serves the start screen on `epsq://start` and the editor on
  `epsq://<project id>`, and forwards the open project's `/api/…` to its server with its
  secret.
- `src/bridge.ts` answers the start screen (`window.epsqDesktop`, typed in
  `apps/web/src/desktop-types.ts`), only to `epsq://start`; `src/bridge-input.ts` checks
  what the page sends; `src/preload.cjs` exposes it.
- `src/project-actions.ts` is what the start screen does to saved projects: keeping a new
  one, settings, removing one, backup and restore (`restoreProject` in
  `@epsq/db`).
- `src/example.ts` makes the Berlin Mitte example ([ADR-0033](../../docs/adr/0033-ship-the-berlin-case-as-rows-for-a-local-project.md)):
  a local project filled with the rows the build ships, with its code lists downloaded.
  `start` and `pnpm dev:desktop` gather it first (`scripts/stage-example.ts`). Until its rows
  are built (see Installers), they say so and the start screen leaves it out.
- `src/open-project.ts` starts a project's server (`src/server-process.ts`) with a new
  secret and the project's person (`EPSQ_PERSON`, [ADR-0031](../../docs/adr/0031-on-the-desktop-the-workstation-names-the-person.md)),
  and stops the previous one only once it listens.
- `src/language-model.ts` checks the language model (`apps/server/scripts/check-model.ts`),
  saves it and gives it to the open project's server by message, so nothing restarts.
- `src/projects.ts` is the saved list and what reaches a server; `src/project-store.ts`
  keeps it in `projects.json` in the user's data folder and the passwords apart in
  `secrets.json`, encrypted with the system keychain (`safeStorage`).
- `src/local-setup.ts` finds and checks the local server for the guided setup;
  `src/local-state.ts` says whether it is kept; `src/local-instance.ts` prepares, backs up
  and restores local projects on it, with the `psql`, `pg_dump` and `pg_restore` of one
  installation, and searches projected CRSs in its `epsq_catalog` database; `src/account.ts` reads the account's full name, the default
  name for a local project's approvals.

A connection to a host other than this computer requires TLS with a certificate that
matches the host (`PGSSLMODE=verify-full`).

## Installers

```bash
sh cases/berlin-mitte/build-example.sh
pnpm --filter @epsq/desktop dist
```

`build-example.sh` builds the example's rows into `cases/berlin-mitte/.cache/example.sql`, with
Docker. Run it once, and again when the case, the ledger's schema or 3DCityDB's version changes.

`dist` builds the editor, bundles the shell, the server and its checks into `stage/`
(`scripts/bundle.ts`), gathers the example and its guide there (`scripts/example.ts`) and makes, in `release/`, a `.dmg` for macOS on Apple Silicon
and an NSIS installer for Windows x64, both from macOS ([ADR-0032](../../docs/adr/0032-package-the-desktop-as-one-bundle-per-process.md)).
`electron-builder.yml` holds their settings; the icon is `build/icon.svg`, rendered to
`build/icon.png` at 1024 px.

As built, the macOS app is signed ad hoc and the Windows installer is unsigned: both are for
testing. To sign and notarise the macOS app, put a Developer ID Application certificate in
the keychain and keep notarisation credentials with `notarytool` once:

```bash
xcrun notarytool store-credentials epsq --apple-id <Apple ID> --team-id <Team ID>
```

then, after `dist` has filled `stage/`, build it again with that identity; electron-builder
notarises it with the kept credentials and staples the ticket to the app:

```bash
APPLE_KEYCHAIN_PROFILE=epsq pnpm --filter @epsq/desktop exec electron-builder --mac -c.mac.identity="Developer ID Application: <name> (<Team ID>)"
```

`spctl -a -vvv -t exec release/mac-arm64/EPSq.app` then says `source=Notarized Developer ID`.

[`AGENTS.md`](AGENTS.md) lists what to check before publishing an installer.
