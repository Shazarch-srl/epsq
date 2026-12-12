# ADR-0030: Run the editor and the server on the workstation, beside a PostgreSQL EPSq guides into place

- Status: Accepted
- Date: 2026-12-11
- The Docker stack for a team is removed by [ADR-0034](0034-epsq-is-a-desktop-application-its-server-is-the-engine.md)

## Context

EPSq runs as a Docker stack: a database, the server and the editor behind a proxy
([deployment](../architecture/deployment.md)). GIS technicians who maintain a model alone,
or who reach their institution's 3DCityDB from their own computer, rarely run Docker or a
server. [R12](../product/roadmap.md#r12--epsq-desktop-v01) asks for a desktop editor that
creates a local project or connects to an existing 3DCityDB, on macOS and Windows, with no
terminal.

The editor is a React and three.js application; the server is Node code that reads
PostgreSQL. 3DCityDB 5.2 needs PostgreSQL 15 or later with PostGIS 3.3 or later, a superuser
to create the PostGIS extension, and `psql` to run its setup scripts
([requirements](https://docs.3dcitydb.org/1.4/first-steps/requirements/),
[setup](https://docs.3dcitydb.org/1.4/first-steps/setup/)).

Options for the shell:

- **Electron.** Chromium and Node in one application. The editor runs on the engine it is
  tested on, and the server's code runs unchanged in a Node process.
- **Tauri.** The system web view (WebKit on macOS, WebView2 on Windows), so WebGL and layout
  differ by platform, and the server still needs a Node runtime beside it.
- **A local server and the user's browser.** No shell to maintain, but nothing to own the
  window, the keychain, the server's lifetime or the first-run flow.

Options for the local database:

- **Guide the installation of a PostgreSQL the person installs**: Postgres.app on macOS,
  which includes PostGIS and runs as the user; EDB's installer on Windows, with Stack Builder
  for PostGIS. Both are the usual ways to get PostgreSQL on those systems and bring `psql`.
  The installation is the person's (administrator rights on Windows, versions EPSq does not
  choose), but EPSq maintains no database binaries.
- **Ship PostgreSQL and PostGIS with EPSq** and run a private instance: no separate
  installer, but EPSq would build, update and license PostgreSQL, PostGIS, GEOS and PROJ for
  every platform, and its installers would grow by a few hundred megabytes.
- **PGlite** (PostgreSQL compiled to WebAssembly), already used by EPSq's tests: one
  connection, no 3DCityDB tooling (citydb-tool) can reach it, and spatial queries are slower.

## Decision

- **Electron** is the desktop shell. Its main process owns the window, the start screen,
  saved projects and connections, the local database's settings and the server's lifetime.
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
- **Local projects live in a PostgreSQL on the workstation that EPSq guides into place.**
  The first local project opens a guided setup: EPSq looks for a running PostgreSQL on this
  computer and for `psql` where Postgres.app, the EDB installer and Homebrew put them. When
  something is missing it says what, for this system, with a link to the installer and
  steps in plain words, and checks again when the person comes back. When it finds a server
  it signs in as the account the installer made (the computer's account in Postgres.app,
  `postgres` with its password on Windows) and checks the version, PostGIS and the right to
  create extensions. Each project is a database of that server.
- **Preparing a project** creates the database and PostGIS, runs 3DCityDB's own
  `create-db.sql` with the installation's `psql`, applies the EPSq migrations, and creates a
  role for daily work holding the editor grants of the [deployment guide](../architecture/deployment.md#connecting-to-an-existing-3dcitydb).
  Setup, migrations and backups use the account the setup signed in with; editing never
  does. The setup also makes one small database, `epsq_catalog`, where the start screen
  looks up projected CRSs before any project exists.
- **Passwords** for saved connections, project roles and the local server are encrypted with
  the operating system's keychain (Electron `safeStorage`). Project files hold no secret.
- The Docker stacks stay the way to develop and test EPSq.

## Consequences

- One code base serves the stack and the desktop: anything the desktop needs from the server
  (the connection check, migrations, project preparation, serving the editor) is built into
  the server and packages, and tested with Docker.
- EPSq ships no database binaries: its installers carry Chromium and Node, and 3DCityDB's
  setup scripts (Apache-2.0). PostgreSQL and PostGIS updates are the person's, through their
  installer; the setup refuses versions below 3DCityDB's requirements and says why.
- The guided setup's texts and links name third-party installers per platform; they are
  reviewed when those installers change. On Windows the EDB installer needs administrator
  rights: an institution may install PostgreSQL for the person.
- If guided installation proves too hard for the people R12 serves, shipping PostgreSQL with
  EPSq remains the alternative; connecting to a 3DCityDB does not depend on it.
- Signing, notarisation and release hosting need the project's Apple and Windows signing
  identities.
- The desktop exposes no MCP endpoint to other programs in 0.1; its command bar works as in
  the stack.
