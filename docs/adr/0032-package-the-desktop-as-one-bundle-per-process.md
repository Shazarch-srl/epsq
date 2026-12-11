# ADR-0032: Package EPSq Desktop as one bundle per process, built with electron-builder

- Status: Proposed
- Date: 2026-12-11

## Context

EPSq Desktop (ADR-0030) runs three programs: the Electron shell, the EPSq server it starts for
the open project, and the read-only connection check. In the repository they run from their
TypeScript sources, which Node strips of types, and they reach `@epsq/*` packages and npm
modules through pnpm's linked `node_modules`. Neither works in an installed app: Node does not
strip types under `node_modules`, and installer tools handle pnpm's links poorly.

Some files are read beside the code: `@epsq/db` reads the EPSq migrations and 3DCityDB's
setup scripts relative to its own module, and `psql`, a program of the person's PostgreSQL,
runs those scripts from disk, so they cannot sit inside an archive only Electron can read.

The installers are a `.dmg` for macOS and an NSIS installer for Windows. The maintainers build
on macOS and have no Windows machine; Windows code signing needs a certificate EPSq does not
have yet, and macOS distribution needs a Developer ID and notarisation.

## Decision

- `apps/desktop/scripts/bundle.ts` bundles each program, with its packages and npm modules,
  into one ES module in `stage/lib/` (`main.mjs`, `server.mjs`, `check-connection.mjs`), with
  Rolldown, the bundler Vite already brings in at the same version. Electron stays external.
  The shell finds the server, the check and the editor beside its bundle, and its sources'
  neighbours when it runs from the repository.
- The stage keeps the layout `@epsq/db` expects: `citydb/` and `migrations/` beside `lib/`, so
  the paths it computes from its module work unchanged. The built editor goes to `web/`.
- electron-builder (`apps/desktop/electron-builder.yml`) makes the installers from the stage,
  as plain files (`asar: false`), so `psql` reads the scripts where they are. Nothing in
  `node_modules` is copied or rebuilt: everything is in the bundles, and no module is native.
- The Windows installer is built on macOS, without Wine. It carries EPSq's name, version and
  icon, and stays unsigned until EPSq has a Windows code signing certificate.
- The macOS app is signed ad hoc until a Developer ID Application certificate signs it, never
  with a development certificate that happens to be in the keychain. A signed release is
  notarised with credentials kept by `notarytool`, outside the repository.
- The app's identifier is `com.gitlab.shazarch.epsq`; its name is EPSq, so the installed app
  and the one run from the repository share the user's data folder.

## Consequences

- One bundling step serves every platform; adding a platform is a target in
  `electron-builder.yml`, not new build code.
- The installed app runs the same code as the repository's, bundled: a module that reads a file
  beside itself must keep that file in the stage at the same relative place, or the bundle
  breaks where the tests do not. `bundle.ts` is where such files are listed.
- Without an archive the app's files can be read and changed on disk; on macOS the signature
  covers them once a Developer ID signs the app.
- An unsigned Windows installer meets SmartScreen's warning, and an ad hoc macOS app needs
  the person to allow it in System Settings; both are for testing until the certificates exist.
- The Windows build is not tried on Windows by the maintainers: each release needs a try on a
  Windows machine before it is published.
- electron-builder and its dependencies are build tools only, listed in
  `THIRD_PARTY_NOTICES.md`; what the installers ship is reviewed there too.
