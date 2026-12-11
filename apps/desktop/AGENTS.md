# apps/desktop

EPSq Desktop depends on software that changes outside this repository. Before each release,
and when one of these publishes a new version, check them in this order and record what you
checked in the PR.

## 3DCityDB

The setup scripts local projects run ship in `packages/db/citydb`, at the one 3DCityDB
version the repository uses. Its README says how to change it; do it in its own PR, never as a
side effect of a release. `psql` reads the scripts from disk, so a packaged build keeps that
folder outside the app archive (`asarUnpack`) and `src/main.ts` passes the unpacked path.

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
