# Keeping a city model current: the Berlin Mitte case

A guided assignment on a real model. You take a survey of the Littenstraße court in Berlin and
bring the city model up to date with it: two corrections to existing buildings and a new
annex. You find features, edit them, deal with what validation says, commit, and check the
result from outside EPSq. About 30 minutes; no CityGML knowledge is needed beyond knowing
what a building is.

What you work on is in [`cases/berlin-mitte`](../../cases/berlin-mitte/README.md): Berlin's
official LoD 2 model of one square kilometre of Mitte, and the survey sheet,
[`survey-2026/README.md`](../../cases/berlin-mitte/survey-2026/README.md). Keep the survey
sheet open beside the editor: it is what you are bringing into the model. The survey is
made up for training; the model is real.

## Before you start

You need Docker and the repository (`corepack enable && pnpm install`). In one terminal:

```bash
pnpm case:up
```

When it says `epsq server listening`, in another terminal:

```bash
pnpm case:load
pnpm case:check
```

`case:load` downloads the tile (3.9 MB) once and imports it; `case:check` lists the steps of
this assignment, all but the first "to do". Run it again whenever you like. Open the editor
at <http://localhost:4330>. You work as "Case trainee"; the help (**Help**, top right)
explains every word EPSq uses.

## 1. Find the court

1. In the **Model** panel, type `Landgericht` in **Find by name or identifier**. Two
   buildings carry that name; each result shows its class and identifier.
2. Pick **Building · DEBE01YYK000019h**. The 3D view frames it and the **Inspector** on the
   right shows what the model says about it: a name, a function (`31001_3015`, AdV's code
   for a court) and **5 building parts**. No number of storeys.
3. Now find it by what it is rather than by name: clear the search, open **Filters**, set
   **Class** to Building, choose **Add a condition** and make it Function _is_ `31001_3015`.
   Two buildings again: both court buildings.

Notice that the court's **Roof type** reads "Missing · required". The project's profile asks
every building for a roof type; Berlin records it on the building parts instead. The
**Missing** section of the Model panel counts the buildings in the same situation. Keep it in
mind for step 3.

## 2. Correct the court from the survey

The survey says two things about the court that the model does not have yet.

1. In the inspector, under **Structure and shape**, choose **List all 5** and open the
   building part **DEBE3DHRvSUoxIfN**. Its roof type is `9999`, "other". The survey found a
   gable roof: `3100`.
2. Choose **Start editing** beside **Attributes**. EPSq asks you to **Start a change set**:
   every edit goes into one, with what it is for and its sources, until you commit it. Write
   `Court corrections from the 2026 survey` and press Enter.
3. Point at **Roof type** and click its pencil. Replace the value with `3100` and choose
   **Save to change set**. The inspector marks the value _draft_ and shows what it was.
4. Go up to the building: **Part of** at the top of the inspector, or Esc. Under
   **Attributes**, choose **Add an attribute… → Storeys above ground**, enter `5`, and save.

The top bar now reads "2 changes · 1 problem".

## 3. Review, source and commit

1. Choose **Review and commit** in the top bar. The **Change set** panel lists your changes
   and what validation found:
   - **Blocks commit**: the change set has no source. Under **Sources**, choose
     **Record a new source…**, keep the kind `survey`, give the title
     `Survey of the Littenstraße court, 2026`, and **Add source**. The finding goes away.
   - **Warning**: the court has no roof type, as you saw in step 1. Warnings do not block a
     commit, but each should be answered. Here the profile is stricter than Berlin's data,
     so choose **Accept with a reason…** and write
     `The court's roof types are recorded on its building parts.` The reason stays with the
     finding in the ledger.
2. Choose **Commit…**, read what it will write ("2 features as new versions"), and
   **Commit**.

Nothing was overwritten: each edited feature got a new version and the old one was kept,
closed. Open the part again and unfold **History**: the current version, committed by you
from the survey with your reason, and the earlier one, imported with the tile.

## 4. Add the annex from its outline

The survey measured a one-storey annex in the court's long courtyard, as a GeoJSON outline
in longitude and latitude, like GPS gives it.

1. In the tool bar on the left of the 3D view, choose **Import from Blender or GeoJSON…** and
   pick `cases/berlin-mitte/survey-2026/annex.geojson`.
2. **Import footprints** shows one footprint, "Court annex (archive)", 72 m². Set **Height of
   each building** to **From “height” (4.2 m)**. Keep the **Ground height** EPSq suggests from
   the buildings nearby. Write `Court annex from the 2026 survey` as what the import is for,
   and **Import 1 building**.
3. The annex appears in the courtyard, in a new change set of its own whose source is the
   file. Validation warns that it has no function and no roof type. In the inspector, fill in
   **Function** `31001_3015` and **Roof type** `1000` (flat), as the survey says, and add
   **Name** `Court annex (archive)` with **Add an attribute…**.
4. In **Review and commit**, add the survey to the sources too (**Add a recorded source…**):
   the file has the outline, the survey sheet the rest. No findings remain. **Commit**.

## 5. Check from outside EPSq

EPSq writes to the 3DCityDB as it is, so any other client sees the result. With `psql` in the
case's database:

```bash
docker compose -p epsq-case -f compose-dev.yaml --env-file .env.case exec db psql -U groma -d groma -c "select f.id, f.termination_date, p.val_string as roof_type from citydb.feature f join citydb.property p on p.feature_id = f.id and p.name = 'roofType' where f.objectid = 'DEBE3DHRvSUoxIfN' order by f.id"
```

Two rows: the version from the tile, closed today, with `9999`, and the current one with
`3100`. Then:

```bash
pnpm case:check
```

Every step should read "done". If one does not, its line says what is missing.

## Start again

To do the assignment again from the beginning, remove the case's stack and database, then
start and load again:

```bash
docker compose -p epsq-case -f compose-dev.yaml --env-file .env.case down -v
```

## What you have done

You found features by name and by attribute, edited a building part and a building, recorded
where the change came from, answered validation, committed, and read the result in the
history and from another client. That is the daily work of keeping a city model current.
The case grows with EPSq: later steps will compare versions before approval, draw a
correction with precise tools, and export the result.
