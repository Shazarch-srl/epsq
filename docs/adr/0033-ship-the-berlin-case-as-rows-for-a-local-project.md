# ADR-0033: Ship the Berlin case as rows for a local project

- Status: Accepted
- Date: 2026-12-12

## Context

EPSq Desktop (ADR-0030) opens on a start screen that can make an empty project or connect to
a database managed elsewhere. Someone who installs it to see what it does has neither a model
nor a database. The Berlin Mitte case (`cases/berlin-mitte`) teaches EPSq on a real model, but
loading it needs Docker, citydb-tool and the repository.

What the case holds has different terms. The tile, the terrain and the map data are under
Datenlizenz Deutschland – Zero 2.0 and may be shipped. The terms of the two AdV code lists are
not established: EPSq's releases exclude the files and databases that contain them
(`THIRD_PARTY_NOTICES.md`).

The person's PostgreSQL can be any version from 15 on. `pg_dump`'s custom format, which
backups use, is not read by an older `pg_restore` than the `pg_dump` that wrote it.

## Decision

- The start screen offers **Explore Berlin Mitte** when the build ships the example. It makes
  a local project like any other: the same preparation (PostGIS, 3DCityDB's scripts, EPSq's
  migrations, a worker role), with one more step that loads the example's rows. It can be
  edited freely and made again beside an earlier one.
- The rows are a plain SQL file of data only, `example.sql`, loaded by `psql` in one
  transaction, with its statistics gathered at the end. It holds what 3DCityDB's setup and the
  migrations do not make: the tile, the terrain, two map layers (orthophotos from Berlin's WMS
  and cadastral building footprints) and the colleague's draft. Settings only newer servers know are left out.
- `cases/berlin-mitte/build-example.sh` builds it from the published tile and the committed
  files, in a 3DCityDB container of its own, through the same domain functions as the editor.
  The file is not committed. Bundling the desktop fails without it.
- The AdV code lists are not in it. The shell downloads them from their publisher when the
  person makes the example, checks their SHA-256 and registers them. When that fails, the
  example opens without its profile, which names them, and shows bare codes.
- The project remembers that it is the example and whether it has its code lists. Its server
  gets `EPSQ_CASE`, and `EPSQ_PROFILE` when it has them, so the editor shows the case's steps
  as it does on the Docker stack.
- The guide is the case's tutorial, the same document for both. Parts that differ are marked in
  it; bundling makes the desktop's version into pages, with the survey's files, that the server
  serves under `/case/guide/` and the shell opens in a window of their own.

## Consequences

- The installers grow by about 8 MB, and building them needs Docker once, and again after a
  change to the ledger's schema, 3DCityDB's version or the case's data. Old rows that no longer
  fit the migrations fail to load, and the half-made project is dropped with the reason.
- Loading the rows switches off the tables' triggers, foreign keys among them, which needs the
  superuser role that making PostGIS already needs.
- Making the example works offline, with bare codes and no orthophotos until there is a
  connection.
- A backup of the example holds its model and ledger. Restored, it is a local project like any
  other, without the guide and its steps.
- If the GDI-DE repository changes a code list, its checksum no longer matches and the example
  opens without names, until a release updates `code-lists.json`.
- The guide generator reads only the Markdown the guide uses and stops the build on anything
  else. A Markdown library would be a dependency for two documents.
