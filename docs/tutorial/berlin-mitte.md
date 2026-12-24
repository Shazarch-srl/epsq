# Keeping a city model current: the Berlin Mitte case

<!-- The parts between `stack` marks are for the Docker stack; the `desktop` comments hold what
EPSq Desktop's guide says in their place (apps/desktop/scripts/guide-page.ts, ADR-0033). -->

A guided assignment on a real model. You take a survey of the Littenstraße court in Berlin and
bring the city model up to date with it: corrections to existing buildings, a roof redrawn, a
new annex drawn from tape measurements, a door and a window put in a wall and a photo laid on
it. You find features, edit them, draw with precise tools, deal with what validation says,
commit and decide between your proposal and a colleague's.
<!-- stack -->
At the end you check the result from outside EPSq and export it.
<!-- /stack -->
About an hour; no CityGML knowledge is needed beyond knowing what a building is.

<!-- stack -->
What you work on is in [`cases/berlin-mitte`](../../cases/berlin-mitte/README.md): Berlin's
[official LoD 2 model](https://daten.berlin.de/datensaetze/3d-gebaudemodelle-im-level-of-detail-2-lod-2-3c7c49af) of one square kilometre of Mitte, and the survey sheet,
[`survey-2026/README.md`](../../cases/berlin-mitte/survey-2026/README.md). Keep the survey
sheet open beside the editor: it is what you are bringing into the model. The survey is
made up for training; the model is real.
<!-- /stack -->
<!-- desktop
What you work on is Berlin's [official LoD 2 model](https://daten.berlin.de/datensaetze/3d-gebaudemodelle-im-level-of-detail-2-lod-2-3c7c49af) of one square kilometre of Mitte and
[the survey sheet](../../cases/berlin-mitte/survey-2026/README.md). Keep the survey sheet open
beside the editor: it is what you are bringing into the model. The survey is made up for
training; the model is real.
-->

## Before you start

<!-- stack -->

You need Docker and the repository (`corepack enable && pnpm install`). First load the case:

```bash
pnpm case:load
```

It starts the case's database, downloads Berlin's tile (3.9 MB) once and imports it,
registers the AdV code lists that say what the tile's codes mean, and opens a colleague's
draft you will meet on the way. Then, in a terminal of its
own:

```bash
pnpm case:up
```

When it says `epsq server listening`, in another terminal:

```bash
pnpm case:check
```

`case:check` lists the steps of this assignment, all but the first "to do". Run it again
whenever you like. Open the editor
at <http://localhost:4330>. Its welcome names the case and the same steps, marked as you
finish them; **Help**, top right, shows them again under Getting started and explains every
word EPSq uses. You work as "Case trainee".

<!-- /stack -->
<!-- desktop
**Explore Berlin Mitte** on the start screen has made everything ready: Berlin's tile in a
project of its own, with terrain, orthophotos, cadastral building footprints and a colleague's
draft you will meet on the way. The editor's welcome names the case and its steps, marked as you finish
them; **Help**, top right, shows them again under Getting started and explains every word EPSq
uses. What you approve is recorded under the name you gave for approvals.

Save the survey's two files where you can find them: you need the photo in step 7, and the
outline if you want to compare it in step 5.

- [gable-end.jpg](../../cases/berlin-mitte/survey-2026/gable-end.jpg), the photo of the gable end
- [annex.geojson](../../cases/berlin-mitte/survey-2026/annex.geojson), the annex's outline

If the example was made without internet, the editor shows Berlin's codes without their names:
`31001_3015` where this guide says Gericht. Make the example again online to have them.
-->

## 1. Find the court

1. In the **Model** panel, type `Landgericht` in **Find by name or identifier**. Two
   buildings carry that name; each result shows its class and identifier.
2. Pick **Building · DEBE01YYK000019h**. The 3D view frames it and the **Inspector** on the
   right shows what the model says about it: a name, a function (**Gericht**, a court, with
   its AdV code `31001_3015`) and **5 building parts**. No number of storeys.
3. Now find it by what it is rather than by name: clear the search, open **Filters**, set
   **Class** to Building, choose **Add a condition** and make it Function _is_ Gericht (`31001_3015`).
   Two buildings again: both court buildings.

4. Before changing anything, see what is already wrong with its shape. In the inspector,
   under **Structure and shape**, choose **Check the geometry**. It reads "6 defects already
   in the data, in its 110 polygons": five roof and wall surfaces folded, and a solid with
   gaps, the shell of the part **DEBE3DhP1MBX8AsD**. Beside the gap, choose **Show in the
   view**: the 3D view turns to the three edges that belong to one face only, outlined
   through the walls in front of them. **Select DEBE3DhP1MBX8AsD** opens that part.

   These defects came with the tile; the survey does not ask you to fix them, and they never
   block your change sets. The part you will correct, **DEBE3DHRvSUoxIfN**, has none: check
   it in step 2 if you like. Had you reshaped a part that has them, EPSq's tools would have
   rebuilt its shape and the defect would be gone; a shape brought in from elsewhere that
   keeps a defective polygon gets a note, "Already in the data before this change", that
   does not block the commit, while a defect the change makes does.

The court has no **Roof type** of its own, yet nothing is reported missing. The project's
profile asks every building for a roof type, and Berlin records it on each building part
instead: a building with parts is complete when every part has one. Had a part lacked it, the
court's inspector would read "Missing on 1 of 5 parts", and a click would select that part.

## 2. Correct the court from the survey

The survey says two things about the court that the model does not have yet.

1. In the inspector, under **Structure and shape**, choose **List all 5** and open the
   building part **DEBE3DHRvSUoxIfN**. Its roof type is **Sonstiges** (`9999`), "other".
   The survey found a gable roof, **Satteldach** (`3100`).
2. Choose **Start editing** beside **Attributes**. EPSq asks you to **Start a change set**:
   every edit goes into one, with what it is for and its sources, until you commit it. Write
   `Court corrections from the 2026 survey` and press Enter. The dialog also offers a
   colleague's draft already started; leave it for now.
3. Point at **Roof type** and click its pencil. Replace the value with `3100` and choose
   **Save to change set**. The inspector marks the value _draft_ and shows what it was.
4. Now its shape. With the part still selected, choose **Correct the roof of the selection**
   in the tool bar on the left of the 3D view (or press C). The inspector reads the part:
   its footprint of 15 corners and its stepped roof. Choose **Gable**, set **Eaves height**
   to `20.3` and **Ridge height** to `29.2`, as the survey's sheet gives them, and keep the
   ridge **Along the long side**. The 3D view shows the new roof in place of the old one;
   choose **Show the shape before the change** (or press Y) to see the old stepped roof
   outlined around it. **Add to change set**.

   The part keeps its identifier, and so do its ground, its walls and the closures toward
   the neighbouring parts: they stand on the same footprint. The old roof surfaces end, and
   the new ones are new features. That is how EPSq tells the history of a shape apart from
   the history of a feature.

5. Go up to the building: **Part of** at the top of the inspector, or Esc. Under
   **Attributes**, choose **Add an attribute… → Storeys above ground**, enter `5`, and save.

The top bar now reads "3 changes · 1 problem · 1 note".

## 3. Review, source and commit

1. Choose **Review and commit** in the top bar. The **Changes** tab lists your changes
   and what validation found:
   - **Blocks commit**: the change set has no source. Under **Sources**, choose
     **Record a new source…**, keep the kind `survey`, give the title
     `Survey of the Littenstraße court, 2026`, and **Add source**. The finding goes away.
   - **Warning**: Case colleague is also changing the court in "Court storeys from the
     building register", not committed yet. A colleague opened that draft before the survey
     came in. A warning does not block the commit: you will look at their draft next.
2. Choose **Commit…**, read what it will write (the part and the court as new versions, with
   the part's surfaces: those that continue, those that end and the new roof), and
   **Commit**.

Nothing was overwritten: each edited feature got a new version and the old one was kept,
closed. Open the part again and unfold **History**: the current version, committed by you
from the survey, and the earlier one, imported with the tile. Choose **Earlier version**: the
3D view outlines its stepped roof over the current gable.

## 4. Decide between two drafts

Your colleague's draft sets the court's storeys too, from an older source. It was opened
before your commit, so committing it now would replace your 5.

1. Choose **Close** in the top bar, then under **Resume…** pick **Court storeys from the
   building register · draft · Case colleague**.
2. The **Changes** tab puts the values side by side. Under the court, "Changed since
   this change set was opened" names your commit, who committed it and when. **Storeys above
   ground: none → 4** is the value the draft was opened on and its proposal; "Now 5, from a
   later commit: yours replaces it" is what committing it would overwrite. "Proposed by Case
   colleague" says whose proposal it is, and **Sources** that it comes from the building
   register extract of 2019.
3. The survey counted the storeys on site in 2026; the extract is older. Decide with the
   survey: choose **Discard the change set…**, then **Discard**. The draft is not deleted: it
   stays in the ledger, rejected, with its source and author.

Open the court and unfold **History**: the current version names your commit and the survey
as its source. Months from now, anyone can tell which survey decided the storeys.

## 5. Draw the annex from the survey's tape

The survey measured a one-storey annex in the court's long courtyard with tape, from the
courtyard's walls: 12.0 m by 6.0 m, its long side parallel to the courtyard's south facade
and 5.7 m from it, its west end 22.7 m from the courtyard's west wall. You draw it with those
numbers, the way a surveyor's sketch is turned into a model.

<!-- stack -->

First put the ground under the court. The case comes with Berlin's official terrain model,
cut to the tile: `cases/berlin-mitte/dgm1/dgm1_392_5819.tif`
([where it comes from](../../cases/berlin-mitte/dgm1/README.md)).

1. Drag the file from your file manager onto the 3D view (or choose **Import…** in the tool
   bar and pick it). The inspector says what EPSq read: 1110 × 1080 cells of 1 m, heights
   26.78 to 40 m, the CRS (25833) and the vertical datum (7837, DHHN2016) from the file. An
   outline in the 3D view shows where it falls: around the whole tile.
2. **Add terrain**. The ground appears under the buildings, and the Model panel lists it under
   **Terrain**, where the eye hides it and shows it again. It is a reference, like the survey:
   no change set opens and nothing in the model changes.
3. Optionally, lay Berlin's orthophotos on it: in **Map layers**, **Add a map service…**,
   paste `https://gdi.berlin.de/services/wms/truedop_2024`, **Read the service**, pick
   **Digitale farbige TrueOrthophotos 2024 (DOP20RGBI)** and **JPEG**, then **Add layer**.
   A few seconds later the photo lies on the ground: roofs, courtyards and streets from above.

<!-- /stack -->
<!-- desktop
The ground is already under the court. In the **Model** panel, **Terrain** lists Berlin's
official terrain model and **Map layers** lists its orthophotos and **Building footprints**.
The eye beside each layer hides or shows it. The orthophotos need an internet connection.
The two footprints are stored in the project for the optional exercise below.
-->

Then draw the annex:

1. Find the courtyard: search `Landgericht` again and pick the other building of that name,
   **DEBE01YYK000017e**, and choose **Top view** in the tool bar. Zoom in on its long
   courtyard, the large one at its southern end.
2. Choose **New building** in the tool bar (or press B). Start a change set called
   `Court annex from the 2026 survey` when prompted. As you point near a wall, dots and
   short dashes show where its corners and edges snap on the drawing plane. Put down two
   guides for the annex:
   - Point inside the courtyard near its south facade, type `5.7` and press P. A dashed line
     appears 5.7 m from the facade in plan, on the side of the pointer. It follows the
     visible terrain. The first guide fixes the plane on which the footprint is drawn.
   - Point inside the courtyard near its west wall, type `22.7` and press P.
3. Point where the two guides cross. The snap mark shows where the corner will go on the
   drawing plane. In an oblique view a short dashed line connects it to the guide when the
   two marks are apart. Click to put down the annex's south-west corner.
4. Point along the first guide, towards the east, type `12` and press Enter: the second corner
   goes 12 m along the guide. The bar under the 3D view shows each length as you type it.
5. Press X for a rectangle, point north into the courtyard, type `6` and press Enter. The
   rectangle closes the outline: "Footprint 72.0 m² · 4 corners · rectangular".
6. In the inspector choose **Flat** and set **Height** to `4.2`; dragging the round handle on the
   roof changes the same height. Keep the **Ground height**
   EPSq reads from the terrain: the note under it names the DGM1, gives the lowest point along
   the outline (the highest beside it) and says the file becomes a source of the change set.
   Choose **Add to change set**.
7. Validation warns that the annex has no function and no roof type. In the inspector, fill in
   **Function** Gericht (`31001_3015`) and **Roof type** Flachdach (`1000`, flat), as the survey
   says.
8. In **Review and commit**, the DGM1 is already among the sources; add the survey too
   (**Add a recorded source…**). No findings remain: the annex stands on the terrain, which
   validation checks as it checks the shape. **Commit**.

The survey also gives the annex's outline as measured with GNSS, in
`survey-2026/annex.geojson`; **Import a file…** would bring it in as it is. The two agree
within 5 cm. The check asks for the drawing, which is what this step teaches. To draw over the
survey instead, choose **Add it as a map layer instead** when you drop the file: its outline
stays in the view as a reference, and the building tool snaps to its corners.

<!-- desktop
### Try a building from a cadastral footprint

After committing the annex, you can practise tracing a new building in a separate draft.
**Building footprints** has two outlines from Berlin's cadastre in gaps in the demo's LoD 2
tile. The cadastre gives the footprint and storeys. The roof and height below are assumptions
for this exercise. [Official ALKIS building dataset](https://daten.berlin.de/datensaetze/alkis-berlin-gebaude-wfs-728b368a)

If your project still has the old **Parcels** layer, choose **Explore Berlin Mitte** again
from **File › Open…** to make a fresh copy for this exercise.

1. In **Model**, search for `DEBE01YYK0000CCK`, select the result and frame it (F). Switch to
   **Top view** (T). The garage outline is immediately west of the selected building,
   centred near E 392316 m, N 5819278 m. Make sure **Building footprints** is visible under
   **Map layers**.
2. Click inside the outline to read its attributes. Look for Rungestraße, Garage, one storey
   and 69.33 m². Close the attributes card.
3. Use **New building** (B) and start a change set named `Garage from a cadastral footprint`.
   Return to **Top view** if the view tilts. Click the four corners in order, waiting for
   the snap mark at each corner, then click the first again to close the footprint. In the inspector
   choose **Flat**, enter a practice height of `3` m and keep the ground height from the
   terrain.
4. Choose **Add to change set**. In **Changes**, under **Sources**,
   use **Add existing source…** and choose
   **ALKIS Berlin Gebäude, Geoportal Berlin**. Inspect the result, then discard
   this practice draft before continuing with the main assignment.
-->

## 6. Put the door and the window in the gable end

The survey taped a door and a window in the gable end of the part you corrected, the narrow
wall facing the courtyard to the north-east (observation 4). EPSq models them as CityGML does
at LoD 3: the part gets an LoD 3 copy of its shell, with holes in the wall that a door and a
window surface fill. Its LoD 2 shell, the one you reshaped, stays as it is.

1. Search `DEBE3DHRvSUoxIfN`: a whole identifier finds a building part too. Pick it, then
   choose **Windows and doors in the walls of the selection** in the tool bar (or press O).
   EPSq asks for a change set: call it `Door and window from the 2026 survey`. The inspector
   reads "No openings yet." and is ready to place a window.
2. Under **Wall**, choose the one that faces north-east and is 7.3 m wide: the part's gable
   end on the courtyard. The view turns to face it from the courtyard and cuts away the
   building across it, which stands closer than the view needs to be. (Pointing at a wall in
   the view and pressing F, **Look at the wall from outside**, does the same.)
3. Under **Kind**, choose **Door**, and set **Width** to `1.2` and **Height** to `2.4`. The
   door's rectangle now follows the pointer on the wall. Click near the wall's base, towards
   its left: the door stands on the base, and the fields say where it went. Set **From the
   left** to `1.5`, as the survey measured it from the wall's left end, and **Add to change
   set**.
4. EPSq is ready for the next door of the same size. Choose **Window** instead and set
   **Height** to `1.8`. Click just above the door: the window's sides snap to the door's, so
   **From the left** already reads 1.5. Set **Above the base** to `3.6` and choose
   **Update in change set**: the window joins the door in the part's new shape. The
   inspector lists the door "on the base" and the window "3.6 m up", both 1.5 m from the
   left.
5. In **Review and commit**, add the survey (**Add a recorded source…**) and **Commit**.

The part keeps its identifier once more; the door and the window are new features of its
wall, each with its own identifier, so a later change can move one without touching the
other.

## 7. Lay the survey's photo on the gable end

The survey also photographed that gable end from the courtyard (observation 5,
`survey-2026/gable-end.jpg`). Taken from the ground, the wall leans away in it. EPSq
straightens it onto the wall by points you match, then lays it on the wall, its door and its
window as a texture, CityGML's appearance, which other clients draw too.

1. Search `DEBE3DHRvSUoxIfN`, pick it and press F to frame it. ⌘-click (Ctrl-click) its gable
   end on the courtyard, above the window: the inspector shows a wall with a door and a window
   under **Filling surface**.
2. Under **Images laid on it**, choose **Lay an image on it…** and choose `gable-end.jpg`. The
   view turns to face the wall from outside, as it did for the openings; F faces it again.
3. Match at least four points: click a corner in the image, then the same corner in the view.
   The wall's own corners are the easiest: its base at each end, the two eaves and the apex.
   A click that misses the wall, on the ground in front of its base, still finds the wall
   where your line of sight meets it. Each point says how far it is from where the others put
   it: a few centimetres is good. The photo lies on the wall as you go.
4. Keep the name and choose **Lay the image**. The photo is now a reference, as a map layer
   is, recorded as a source with its checksum.
5. Open `gable-end` under **Images laid on it** and choose **Lay as texture…**. Keep the theme
   `Facade photos` and choose **Lay as texture**. EPSq asks for a change set: call it
   `Gable end photo from the 2026 survey`.
6. **Review and commit** lists the straightened photo as the source, derived from yours.
   **Commit**. In the Model panel, under **Textures**, choose **Facade photos**: the 3D view
   draws the photo on the wall, its door and window over the ones you placed.

<!-- stack -->

## 8. Check from outside EPSq

EPSq writes to the 3DCityDB as it is, so any other client sees the result. With `psql` in the
case's database:

```bash
docker compose -p epsq-case -f compose-dev.yaml --env-file .env.case exec db psql -U epsq -d epsq -c "select f.id, f.termination_date, p.val_string as roof_type from citydb.feature f join citydb.property p on p.feature_id = f.id and p.name = 'roofType' where f.objectid = 'DEBE3DHRvSUoxIfN' order by f.id"
```

Four rows: the version from the tile, closed today, with `9999`; the one with the gable,
closed when the door and the window came in; the one with them, closed when the photo was
laid; and the current one. All four have the same identifier, `DEBE3DHRvSUoxIfN`: neither the
new roof, the openings nor the texture made it a new part. Then:

```bash
pnpm case:check
```

Every step should read "done". If one does not, its line says what is missing.

## 9. Export the model and read it back

The model is not locked in EPSq: it leaves with its history as CityGML 3.0, written by
citydb-tool, 3DCityDB's own exporter, and comes back the same.

```bash
pnpm case:export
```

It exports the case's database twice: its history as CityGML 3.0 Versioning, one Version for
the tile as imported and one for each of your commits, and the current model as CityJSON. It
imports each file into a new, empty 3DCityDB and compares it with the case's, fact by fact.
In under a minute it reads "History as CityGML 3.0 Versioning (history.gml): … versions, …
facts, all read back the same."

Open `.cache/exchange/epsq-case/history.gml` and search for `DEBE3DHRvSUoxIfN`. The part is
there once for each of its versions: first as `DEBE3DHRvSUoxIfN_t1` inside
`DEBE01YYK000019h_t1`, the court as the tile had it, with its stepped roof; last as
`DEBE3DHRvSUoxIfN` inside the current court, with the gable, the door and the window; the
photo is the court's `app:Appearance` of the theme `Facade photos`.
The renamed one keeps its objectid as `gml:identifier`. At the end of the file, each `vers:Version` lists
the versions that belong together, and each `vers:VersionTransition` names your change set's
intent and what it replaced.

CityJSON keeps no history and less than CityGML: the command lists, by property, what did not
come back the same, such as the external references Berlin gives every building and, for
now, the door, the window and the photo on them, without calling it a failure.

## Start again

To repeat the assignment from the beginning, remove the case's stack and database, then
load the case again and start the editor.

```bash
docker compose -p epsq-case -f compose-dev.yaml --env-file .env.case down -v
pnpm case:load
pnpm case:up
```

<!-- /stack -->
<!-- desktop
## Start again

Every step in the editor's Help should read done. To repeat the assignment from the beginning,
choose **File › Open…**, then **Explore Berlin Mitte** again: it makes a new project beside this
one, which stays as it is.
-->

## What you have done

You found features by name and by attribute, checked what was already wrong with a shape before
touching it, edited a building part and a building, redrew a roof keeping the part's identity,
put the official terrain under the model, drew a building from tape measurements, put a door and
a window where the survey taped them, laid the survey's photo on their wall, recorded where the
changes came from, answered validation, committed, compared a colleague's draft with what was committed since and decided with the
survey, and read the result in the history.
<!-- stack -->
You also read it from another client, and exported it with its history and read it back.
<!-- /stack -->
That is the daily work of keeping a city model current.
