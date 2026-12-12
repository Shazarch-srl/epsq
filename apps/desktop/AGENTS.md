# apps/desktop

EPSq Desktop depends on software that changes outside this repository. Before each release,
and when one of these publishes a new version, check them in this order and record what you
checked in the PR.

## 3DCityDB

The setup scripts local projects run ship in `packages/db/citydb`, at the one 3DCityDB
version the repository uses. Its README says how to change it; do it in its own PR, never as a
side effect of a release. `psql` reads the scripts from disk, so the installers keep the app as
plain files (`asar: false` in `electron-builder.yml`, ADR-0032).

## The PostgreSQL the person installs

The guided setup (`src/local-setup.ts`, `apps/web/src/start/LocalServerSetup.tsx`) leads the
person through someone else's installer. Check that:

- The download links (the constants in `LocalServerSetup.tsx`) still open the page the steps
  describe.
- The steps still match the installers: Postgres.app's Initialize button and its prompt
  allowing an app to connect; the EDB installer's port, `postgres` password and Stack Builder
  with PostGIS under Spatial Extensions.
- `programFolders` still knows where the installers put `psql`. It looks for PostgreSQL
  versions up to the first in `VERSIONS`: raise it when a release gets near. A new install
  location gets a case in `local-setup.test.ts`.
- The newest PostgreSQL and PostGIS meet the shipped 3DCityDB's requirements; the minimums are
  in `packages/db/src/local-server.ts`.

Then take the setup on a clean account from "not installed" to an open local project, with
Postgres.app on macOS and the EDB installer on Windows, and reopen it after a restart.

## Electron

Update `electron` in `package.json` to a supported major, read its breaking changes for the
APIs the shell uses (`safeStorage`, `utilityProcess`, `protocol`), and update
`THIRD_PARTY_NOTICES.md`.

## Language models

The adapters (`apps/server/src/model-providers.ts`) follow three providers' APIs. Check that
Settings still accepts a current model of Anthropic and of OpenAI and one on a compatible server,
and that each answers a question that needs a tool.

## The installers

`pnpm --filter @epsq/desktop dist` builds the macOS `.dmg` and the Windows installer in
`release/` (ADR-0032). Before publishing one:

- A module that reads a file beside its code needs that file in `scripts/bundle.ts`, at the
  same place relative to `lib/`. Open a local project and a connection in the built app, not
  only from the repository.
- Build the example again (`cases/berlin-mitte/build-example.sh`), and make it in the built app:
  its code lists, orthophotos, steps and guide are there. Make it once offline too.
- Set up a language model in Settings, ask it something in the editor, and find it again after a
  restart.
- Try the Windows installer on Windows 11 x64: install, set up the local server with the EDB
  installer, make a project, reopen it after a restart, uninstall.
- Sign and notarise the macOS app with the Developer ID (`apps/desktop/README.md`), and check
  it opens on another Mac without a warning.
- Review `THIRD_PARTY_NOTICES.md` against what the built app contains.
