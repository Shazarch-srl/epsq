# apps/desktop

EPSq Desktop's shell (Electron, [ADR-0030](../../docs/adr/0030-run-editor-server-and-postgresql-on-the-workstation.md),
roadmap [R12](../../docs/product/roadmap.md#r12--epsq-desktop-v01)). This first slice opens the
database that the `PG*` variables of its environment name, as the server does:

```bash
PGHOST=localhost PGPORT=54320 PGUSER=epsq PGPASSWORD=epsq-dev-only PGDATABASE=epsq \
  EPSQ_PROFILE=../../profiles/example-lod2.json pnpm --filter @epsq/desktop start
```

`start` builds the editor, then runs Electron, which downloads its binary on first use.

- `src/main.ts` starts the server (`apps/server/src/main.ts`) as a child process on a free
  loopback port, with a secret made at launch (`EPSQ_ACCESS_TOKEN`) and the computer account's
  name as the person (`EPSQ_PERSON`, [ADR-0031](../../docs/adr/0031-on-the-desktop-the-workstation-names-the-person.md)).
  Only the connection's and the project's variables reach it. A database the server will not
  open is reported in a dialog with the server's reason.
- `src/app-origin.ts` serves the editor's build from `epsq://app` and forwards `/api/…` to
  the server with the secret, as the stack's proxy strips `/api`. The origin is the same at
  every launch, so the editor's saved view preferences stay.
- `src/server-process.ts` forks the server and waits for the port it logs.

Not here yet: the start screen, saved projects and connections with the keychain, the private
PostgreSQL, the person's full name and Settings, packaging and signing. The roadmap lists them.
