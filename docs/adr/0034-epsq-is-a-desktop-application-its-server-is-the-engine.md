# ADR-0034: Make EPSq a desktop application; its server is the engine inside it

- Status: Accepted
- Date: 2026-12-12
- Supersedes [ADR-0011](0011-people-are-identified-by-a-trusted-proxy.md), and the served stack
  in [ADR-0030](0030-run-editor-server-and-postgresql-on-the-workstation.md) and
  [ADR-0031](0031-on-the-desktop-the-workstation-names-the-person.md)

## Context

EPSq came in two forms built from one code base: EPSq Desktop (ADR-0030), and a Docker stack
that served the editor to a team behind a proxy naming each person (ADR-0011). The served
stack had no users. It still had to be kept: a second way to configure every feature, a
second answer to who makes a request, an nginx image with its licence review, and a guide to
running a proxy safely. It had already fallen behind: its Compose file never passed the
command bar's model to the server.

Serving a team also means managing access: accounts or single sign-on, and what each person
may do. EPSq does not want that work now. PostgreSQL already does it for the database where
the model lives.

Development ran in the stack's other half, the development Compose file with the editor in a
browser, because the desktop rebuilt the whole editor at each start.

## Decision

- **EPSq is an application for one person, on one model at a time.** A feature is done when it
  works in EPSq Desktop.
- **The server is the application's engine.** The shell starts it, gives it its settings and
  is the only one it answers (ADR-0030). It has no accounts, no settings of its own and no
  other way to name people than the person it is started for (ADR-0031).
- **The served stack is removed**: `compose.yaml`, the `server` and `web` images, nginx and
  the proxy header (`EPSQ_AUTH_HEADER`).
- **People work together through the database.** Each has EPSq Desktop and connects to the
  same 3DCityDB, with a role its administrator grants
  ([connecting to an existing 3DCityDB](../architecture/deployment.md#connecting-to-an-existing-3dcitydb)).
- **The person's settings are kept by the shell**, secrets in the system keychain. A project's
  connection reaches its server as environment variables when it starts. The language model
  is the person's, the same for every project: they set it up in a Settings window, opened from
  the menu beside whatever they are doing, and the shell sends it with its key to the running
  server by message. A change applies at once, without a restart that could cut off a commit.
- **Docker is a development tool**: it runs the databases EPSq is developed and tested on, and
  the same server and editor for a browser. Its server names a fixed person
  (`EPSQ_DEV_PERSON`), so everything it publishes is reachable from this computer alone.
- **The desktop is developed live.** `pnpm dev:desktop` opens the shell on the editor's
  sources, so a change shows without a build.

## Consequences

- One way to configure, identify and try a feature. What works in development and not on the
  desktop is a bug, not a difference between two products.
- Nobody uses EPSq from a browser without installing it, and no identity provider verifies the
  name recorded for an approval. An institution that needs to know who approved each change
  gives each person their own database role.
- Serving EPSq to a team again needs a new decision on access first. The removed stack is in
  the repository's history, up to commit `ee62dfe`.
- The development server must stay off the network: the server listens on the loopback
  interface unless `EPSQ_HOST` says otherwise, as it does inside its container, and Compose
  publishes ports on `127.0.0.1`.
