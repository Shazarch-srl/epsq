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
Berlin's [dataset record](https://daten.berlin.de/datensaetze/3d-gebaudemodelle-im-level-of-detail-2-lod-2-3c7c49af)
identifies the licence; see also the [licence text](https://www.govdata.de/dl-de/zero-2-0).

## The code lists

Functions and roof types carry AdV codes (`31001_3015`, `1000`) with no code space: the file
names the AdV CityGML profile in its schema locations, not the code list of each value
(docs/architecture/schema-registry.md, "Code spaces"). EPSq does not guess a list, so the
case supplies them: `load.sh` registers AdV's code lists in the case's 3DCityDB, and the
case's profile, [`profile.json`](profile.json), names them for `bldg:function` and
`bldg:roofType` (`codeLists`, ADR-0013). The editor then shows "Gericht" beside `31001_3015`
and checks every code against its list.

| List               | URL (the code list's identifier)                                                           | SHA-256                                                            |
| ------------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Building functions | `https://repository.gdi-de.org/schemas/adv/citygml/Codelisten/BuildingFunctionTypeAdV.xml` | `0acfebac564b31ce212496e07779ae5044bba74f54e548de0e7183bb3d476e58` |
| Roof types         | `https://repository.gdi-de.org/schemas/adv/citygml/Codelisten/RoofTypeTypeAdV.xml`         | `8b2e2c9eba33f383b9fcd4b6a3f28c8804347c58547b4c2349eeacf394970254` |

Both are GML dictionaries of the AdV CityGML profile, published by the GDI-DE repository.
`load.sh` downloads them into the local `.cache/` directory and checks their SHA-256, like
the tile. EPSq releases exclude those XML files and database snapshots containing the
imported lists. The public sources reviewed so far identify the dictionaries and where to
download them. The terms for reusing the files are still unconfirmed. See the
[third-party notices](../../THIRD_PARTY_NOTICES.md#material-and-provenance).

## The survey

[`survey-2026/`](survey-2026/README.md): observations on the court that the model does not
have yet, a part's roof to redraw, a new annex measured with tape (and GNSS), a door and a
window, and a photo of the wall they are in. **The survey, its photo included, is constructed
for training**; the model is real.

## The terrain

[`dgm1/`](dgm1/README.md): Berlin's official terrain model (DGM1, 1 m, laser scan of
November–December 2025) cut to the tile's buildings, 1.8 MB. The trainee drops it on the 3D
view to see the ground under the model, and the annex then takes its ground height from it
(roadmap R6; `check.sql` step 11). Unlike the model it is committed: the cut
is ours, and its README says how it was made from the two published sheets (35 MB).

## The colleague's draft

[`draft.json`](draft.json): a change set a colleague opened from an older building register
before the survey came in, proposing 4 storeys for the court where the survey counts 5.
`load.sh` opens it as "Case colleague", through the same domain operations as the editor
(`apps/server/scripts/open-draft.ts`), so the trainee has two drafts on one value to compare
and decide between (roadmap R4). **The register extract is made up for training**, like the
survey.

## The example in EPSq Desktop

**Explore Berlin Mitte** on EPSq Desktop's start screen makes this case a local project
([ADR-0033](../../docs/adr/0033-ship-the-berlin-case-as-rows-for-a-local-project.md)).
`build-example.sh` builds its rows into `.cache/example.sql`, in a database of its own: the tile,
the references of [`references.json`](references.json) and the colleague's draft. Besides the
terrain, the references are Berlin's orthophotos, linked from their service, and two cadastral building footprints from
[`map/`](map/README.md). The AdV code lists are not among them: the app downloads
the ones [`code-lists.json`](code-lists.json) names when a person makes the example.

## Run it

The case runs in its own copy of the development stack (project `epsq-case`, ports 54330,
4340 and 4330), so it never touches the development database.

```bash
pnpm case:load    # once: the database, the tile, the AdV code lists and the colleague's draft
pnpm case:up      # in its own terminal: the server and editor
pnpm case:check   # at any time: which steps of the assignment are done
```

The server checks the case's profile at start and refuses to start before the code lists it
names are registered: load first, or `case:load` restarts the server once it has registered
them.

The editor is at <http://localhost:4330>, where you work as "Case trainee". To start
again from the beginning, remove the stack and its database, then load again:

```bash
docker compose -p epsq-case -f compose-dev.yaml --env-file .env.case down -v
```

## Files

- `load.sh` — downloads and checks the tile and the code lists, imports the tile with
  citydb-tool 2.0.0, registers the lists (`register-codelist` in `@epsq/db`) and opens the
  colleague's draft.
- `build-example.sh` — builds the rows of EPSq Desktop's example from the tile, `references.json`
  and `draft.json`.
- `references.json` — the terrain and map layers the example starts with, and their sources.
- `code-lists.json` — where the AdV code lists are published, and their checksums.
- `draft.json` — the colleague's draft: person, intent, source and operations.
- `profile.json` — the case's completeness profile: the AdV code lists for functions and
  roof types; `.env.case` sets `EPSQ_PROFILE` to it.
- `case.json` — the case's title, summary, model source and tutorial, which the editor shows in its
  welcome and Getting started when the server runs with `EPSQ_CASE` naming this folder, as
  the case's stack does.
- `check.sql` — what each step of the assignment leaves in the database, as done or to do;
  `check.sh` runs it, and the editor shows its result beside the case. The server's `case-berlin-mitte.db.test.ts` does the assignment through
  the API and runs the same check, so the case keeps working as EPSq changes.
