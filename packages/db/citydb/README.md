# 3DCityDB setup scripts

EPSq Desktop sets up 3DCityDB in each new local project by running these scripts with `psql`
(`runCityDbSetup`, ADR-0030). They are the `postgresql/sql-scripts` folder of a 3DCityDB
release, unchanged, with its `LICENSE` (Apache-2.0) and `version.txt`. Line endings stay as
published (`.gitattributes`). Code reaches them through `CITYDB_SCRIPTS` in `@epsq/db`.

| Version | Source                                                                                                          | SHA-256 of the archive                                             |
| ------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 5.1.4   | [3dcitydb-5.1.4.zip](https://github.com/3dcitydb/3dcitydb/releases/download/v5.1.4/3dcitydb-5.1.4.zip) (GitHub) | `54a2cad8cfed44068373bbc9b8b6affbc0a2dfe5fdaa793093dddb26773a8d73` |

## Changing the 3DCityDB version

The repository uses one 3DCityDB version everywhere, and `citydb-version.test.ts` fails until
these all agree:

1. `sh packages/db/scripts/vendor-citydb.sh <version>` replaces the scripts and prints the
   archive's SHA-256: put the version, link and hash in the table above.
2. Change the image tag `3dcitydb/3dcitydb-pg:<pg>-<postgis>-<version>` in `compose.yaml` and
   `compose-dev.yaml`; pick the tag from the [3DCityDB images](https://hub.docker.com/r/3dcitydb/3dcitydb-pg/tags).
3. Regenerate the registry fixture against the new image (`pnpm --filter @epsq/db fixture`),
   and read the registry tests that fail: a changed class or property is a change in EPSq.
4. Read the release's requirements (docs.3dcitydb.org, "Requirements") and update
   `MIN_POSTGRESQL` and `MIN_POSTGIS` in `src/local-server.ts` when they changed.
5. Read the release notes for a new `upgrade-db.sql` step. Local projects made with the
   previous version keep it; upgrading them is not built yet (roadmap R12).
6. Run `pnpm check`, `pnpm test:db` with `EPSQ_PSQL` set, `pnpm exchange --edits`, and make a
   local project in EPSq Desktop.
7. Update the version in `THIRD_PARTY_NOTICES.md`, `docs/adr/0003-version-by-termination.md`
   (Dev stack) and wherever `git grep <old version>` finds it.
