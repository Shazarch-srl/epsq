# The Berlin Mitte case

A small, real, populated 3DCityDB and a later survey, to learn EPSq on what it is for:
keeping an existing city model current (roadmap R2). The guided assignment is
[docs/tutorial/berlin-mitte.md](../../docs/tutorial/berlin-mitte.md); this folder holds what
it works on.

## The model

Berlin's official LoD 2 building model, tile `LoD2_392_5819`: one square kilometre of Mitte
around the Littenstraße court (763 buildings, 962 building parts, CityGML 1.0, AdV profile).

| Field    | Value                                                                             |
| -------- | --------------------------------------------------------------------------------- |
| Source   | Senatsverwaltung für Stadtentwicklung, Bauen und Wohnen Berlin, 3D-Gebäudemodelle |
| Download | `https://gdi.berlin.de/data/a_lod2/atom/LoD2_392_5819.zip` (3.9 MB)               |
| SHA-256  | `2ee22ab8f9780e47100d332771d11ad72f8eaaa4b06168ad398819f5092282fc`                |
| Licence  | Datenlizenz Deutschland – Zero – Version 2.0 (dl-de/zero-2-0)                     |
| CRS      | ETRS89 / UTM zone 33N (EPSG:25833), heights DHHN2016                              |

The file is downloaded, not committed: `load.sh` fetches it once and refuses a file with
another checksum, so everyone works on the same model. If Berlin replaces the tile, the case
needs a new checksum and its assignment checked again.

## The survey

[`survey-2026/`](survey-2026/README.md): observations on the court that the model does not
have yet, a part's roof to redraw, and a new annex measured with tape (and GNSS). **The survey
is constructed for training**; the model is real.

## Run it

The case runs in its own copy of the development stack (project `epsq-case`, ports 54330,
4340 and 4330), so it never touches the development database.

```bash
pnpm case:up      # in its own terminal: the database, server and editor
pnpm case:load    # once: download the tile and import it
pnpm case:check   # at any time: which steps of the assignment are done
```

The editor is at <http://localhost:4330>, where you work as "Case trainee". To start
again from the beginning, remove the stack and its database, then load again:

```bash
docker compose -p epsq-case -f compose-dev.yaml --env-file .env.case down -v
```

## Files

- `load.sh` — downloads, checks and imports the tile with citydb-tool 1.4.1.
- `case.json` — the case's title, summary and tutorial, which the editor shows in its
  welcome and Getting started when the server runs with `GROMA_CASE` naming this folder, as
  the case's stack does.
- `check.sql` — what each step of the assignment leaves in the database, as done or to do;
  `check.sh` runs it, and the editor shows its result beside the case. The server's `case-berlin-mitte.db.test.ts` does the assignment through
  the API and runs the same check, so the case keeps working as EPSq changes.
