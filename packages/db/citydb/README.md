# 3DCityDB setup scripts

EPSq Desktop sets up 3DCityDB in each new local project by running these scripts with `psql`
(`runCityDbSetup`, ADR-0030). They are the `postgresql/sql-scripts` folder of a 3DCityDB
release, unchanged, with its `LICENSE` (Apache-2.0) and `version.txt`. Line endings stay as
published (`.gitattributes`). Code reaches them through `CITYDB_SCRIPTS` in `@epsq/db`.

| Version | Source                                                                                                          | SHA-256 of the archive                                             |
| ------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 5.2.0   | [3dcitydb-5.2.0.zip](https://github.com/3dcitydb/3dcitydb/releases/download/v5.2.0/3dcitydb-5.2.0.zip) (GitHub) | `2bdd06dfaa152f6c763ac9f19856ed7700a7415aea67f4f2189fad539e39c6e1` |

## Changing the 3DCityDB version

The repository uses one 3DCityDB version everywhere, and `citydb-version.test.ts` fails until
these all agree:

1. `sh packages/db/scripts/vendor-citydb.sh <version>` replaces the scripts and prints the
   archive's SHA-256: put the version, link and hash in the table above.
2. Change the image tag `3dcitydb/3dcitydb-pg:<pg>-<postgis>-<version>` in `compose.yaml` and
   `compose-dev.yaml`; pick the tag from the [3DCityDB images](https://hub.docker.com/r/3dcitydb/3dcitydb-pg/tags)
   and check its platforms: 5.2.0 is published for linux/amd64 only, which an Apple silicon
   Mac pulls with `docker pull --platform linux/amd64` and runs emulated.
3. Start a database from the new image beside the development stack, which keeps the volume
   its first start set up: its own project, a copy of `.env.dev` with other ports, a new volume.

   ```bash
   docker compose -p epsq-citydb -f compose-dev.yaml --env-file .env.citydb up -d --wait db
   ```

   Regenerate the registry fixture against it (`pnpm --filter @epsq/db fixture` with `PGPORT`
   set to its port, then `pnpm format`), and read every registry test that fails: a changed
   class or property is a change in EPSq.
4. Read the release's requirements (docs.3dcitydb.org, "Requirements") and update
   `MIN_POSTGRESQL` and `MIN_POSTGIS` in `src/local-server.ts` when they changed.
5. Read the release notes and `sql-scripts/upgrade/` for what upgrading a database changes.
   Local projects made with the previous version keep it; upgrading them is not built yet
   (roadmap R12).
6. Check that the pinned `3dcitydb/citydb-tool` image supports the new version: it refuses a
   3DCityDB it does not know, and the case loaders and `exchange.sh` use it.
   `docker run --rm 3dcitydb/citydb-tool:<tag> --version` names the versions it supports.
   When it does not support the new one, move to a
   [release](https://github.com/3dcitydb/citydb-tool/releases) that does:
   - Change the tag in `packages/db/scripts/exchange.sh`, `cases/berlin-mitte/load.sh`,
     `cases/compat.sh` and `docs/architecture/deployment.md`; `citydb-version.test.ts` fails
     until they agree.
   - Read its changelog for changed import and export options and defaults (2.0.0 exports
     valid features only unless `--validity` says otherwise).
   - `toVersioning` in `@epsq/core` (ADR-0015) reads its CityGML export as text: compare an
     export with the fixture in `versioning.test.ts`, and let step 7's `exchange.sh` read the
     history back.
   - Load the Berlin case and one compatibility case (`sh cases/compat.sh <case>`) into new
     stacks, as in step 3, never into a database someone uses.
7. Run `pnpm check`. On the new database, apply the migrations (`node
   packages/db/scripts/migrate.ts` with its `PG*` settings), install the stack's dependencies
   once (its `deps` service: `exchange.sh` runs the others alone) and load a model (the Berlin
   tile: the `.db` tests expect more than 10,000 walls). Run the `.db` tests there with
   `EPSQ_PSQL` set, and `sh packages/db/scripts/exchange.sh epsq-citydb .env.citydb --edits`.
   Then make a local project in EPSq Desktop.
8. Update the version in `THIRD_PARTY_NOTICES.md` (rescan the database image, and the
   citydb-tool image when it changed) and wherever
   `git grep <old version>` finds it. Dated records keep the version they were made with:
   ADR verifications and comments on rows captured from a database.
