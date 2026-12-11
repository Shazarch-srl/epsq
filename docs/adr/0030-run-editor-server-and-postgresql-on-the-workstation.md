# ADR-0030: Run the editor, the server and a private PostgreSQL on the workstation

- Status: Proposed
- Date: 2026-12-11

## Context

EPSq runs as a Docker stack: a database, the server and the editor behind a proxy
([deployment](../architecture/deployment.md)). GIS technicians who maintain a model alone,
or who reach their institution's 3DCityDB from their own computer, rarely run Docker or a
server. [R12](../product/roadmap.md#r12--epsq-desktop-v01) asks for a desktop editor that
creates a local project or connects to an existing 3DCityDB, on macOS and Windows, with no
terminal.

The editor is a React and three.js application; the server is Node code that reads
PostgreSQL. 3DCityDB v5 needs PostgreSQL with PostGIS, and its setup is a set of `psql`
scripts ([3DCityDB setup](https://docs.3dcitydb.org/1.3/first-steps/setup/)).

Options for the shell:

- **Electron.** Chromium and Node in one application. The editor runs on the engine it is
  tested on, and the server's code runs unchanged in a Node process.
- **Tauri.** The system web view (WebKit on macOS, WebView2 on Windows), so WebGL and layout
  differ by platform, and the server still needs a Node runtime beside it.
- **A local server and the user's browser.** No shell to maintain, but nothing to own the
  window, the keychain, the database's lifetime or the first-run flow.

Options for the local database:

- **Guide the installation of a third-party PostgreSQL** (Postgres.app; EDB's installer and
  Stack Builder for PostGIS on Windows). Administrator rights, a system service, a port that
  may already be taken, versions EPSq has not tested, and screens EPSq does not control.
- **Ship PostgreSQL and PostGIS with EPSq** and run a private instance for the user.
- **PGlite** (PostgreSQL compiled to WebAssembly), already used by EPSq's tests: one
  connection, no 3DCityDB tooling (citydb-tool) can reach it, and spatial queries are slower.

## Decision

- **Electron** is the desktop shell. Its main process owns the window, the start screen,
  saved projects and connections, and the lifetime of the server and the private database.
- **The server runs in a child process of the shell**, from the same code as the Docker
  image, with its settings passed as at any other start. It listens only on the loopback
  interface, on a free port, and answers only requests that carry a secret made at each
  launch. The editor is served under an origin of the shell (a custom scheme) that forwards
  API calls with that secret: no web page or other program on the machine can use the API.
  Each project has its own origin, `epsq://<project id>`, the same at every launch whatever
  the port, so the editor's saved view of a project (camera, open change set, layers) stays
  with it; the start screen has `epsq://start`, the only page given the shell's bridge.
- **One model at a time.** A new connection is checked, only reading, before it is saved.
  Opening a project starts a server for it, which runs the same check before it listens;
  the previous server stops only once the new one listens. A project that will not open
  leaves the open one as it was.
- **Local projects use a private PostgreSQL shipped with EPSq**: PostgreSQL 17 and PostGIS
  3.4, the versions of the `3dcitydb/3dcitydb-pg` image EPSq is tested with, without
  PostGIS raster. The first local project initialises one instance in the user's data folder.
  It runs as the user, only while EPSq has a local project open, listens on loopback only and
  requires passwords (SCRAM). It is not a system service and needs no administrator rights.
  Each project is a database of that instance.
- **Preparing a project** creates the database and PostGIS, runs 3DCityDB's own
  `create-db.sql` with the shipped `psql`, applies the EPSq migrations, and creates a role
  for daily work holding the editor grants of the [deployment guide](../architecture/deployment.md#connecting-to-an-existing-3dcitydb).
  Setup, migrations and backups use the owner role; editing never does.
- **Passwords** for saved connections and for the private instance are encrypted with the
  operating system's keychain (Electron `safeStorage`). Project files hold no secret.
- The Docker stacks stay the way to develop, test and serve EPSq to a team.

## Consequences

- One code base serves the stack and the desktop: anything the desktop needs from the server
  (the connection check, migrations, project preparation, serving the editor) is built into
  the server and packages, and tested with Docker.
- Installers carry Chromium, Node, PostgreSQL and PostGIS with GEOS and PROJ: a few hundred
  megabytes. PostgreSQL minor updates arrive with EPSq updates. A PostgreSQL major upgrade
  needs `pg_upgrade` or a dump and restore; it is out of scope for 0.x.
- PostGIS is GPL-2.0-or-later: its notice and source offer ship with the installers, kept
  apart from EPSq's Apache-2.0 code ([THIRD_PARTY_NOTICES](../../THIRD_PARTY_NOTICES.md)).
- Reproducible PostgreSQL and PostGIS builds for macOS (Apple Silicon) and Windows x64 must
  be found or made; the shell spike decides. If shipping them fails, guiding a third-party
  installation remains the fallback for local projects; connecting to a 3DCityDB does not
  depend on it.
- Signing, notarisation and release hosting need the project's Apple and Windows signing
  identities.
- The desktop exposes no MCP endpoint to other programs in 0.1; its command bar works as in
  the stack.
