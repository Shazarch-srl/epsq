# UX review

Where the editor stands against `guidelines.md` and principles 7–8. Updated as gaps close;
the order is the order of work.

Reviewed 2026-12-03 on the M1 editor (tree, viewport, inspector, change-set bar, bottom
panel), light and dark themes, 800 × 600 and wider. Reviewed again 2026-12-04 after the
interface revision (R2–R6: tool bar, commands, layers, inspector schema, help), light and
dark, keyboard only, 800 × 600 and 1280 × 800.

## What already works

- One screen, no modes; the change-set bar always says what you are working on and its state.
- Honest states: skeletons, empty states that teach, errors with cause and retry.
- Committing and discarding cannot be undone and ask for confirmation inline.
- Forms come from the registry; codes show their meaning when the codelist is known.
- Severity is shown with text, not colour alone; design tokens for every colour and space;
  light and dark themes; visible focus.
- The 3D view (U3, 2026-12-03): sky and sun light, roofs and walls in their own tones,
  edges, a ground with a 50 m grid fading into the horizon, hover, eased flights, a compass
  that faces north on click, "frame selection" and "show the whole area" buttons and keys,
  zoom towards the pointer, and the controls explained in the view. Edges cost about 130 ms
  for a full 3,000-building area load.
- For people new to CityGML (U4, 2026-12-03): plain labels only, CityGML names on hover or
  with the "CityGML names" switch; levels of detail read "LoD 2"; a first-run welcome with
  three steps; a Help dialog with getting started and the words EPSq uses; those words are
  explained where they first appear (change set, source, finding, version).
- Problems where they are (U5, 2026-12-03): features with open findings carry a mark in the
  tree, a severity colour in the 3D view (with a legend) and a Findings section in the
  inspector; a property a finding names shows it under the value. Clicking a property's name
  tells where its value comes from: the change set, person, date and sources that set it, or
  the data EPSq started with. The address names the selected feature (`#feature=…`), so a
  selection can be shared.
- Identity and contrast (U6, 2026-12-03): the EPSq mark (a groma seen from above: the
  surveyor's cross with four plumb lines) in the bar and as favicon; system fonts, nothing to
  download; the tab title names the selected feature; long lists of related features read as
  a summary ("2 roof surfaces, 8 wall surfaces…") with the full list one click away.
  `apps/web/src/styles/tokens.test.ts` checks WCAG AA contrast of every token pair the UI
  draws, in both themes, on every `pnpm check`.

- New building (M2, 2026-12-04): class first ("New building", <kbd>B</kbd>), then two
  steps in the inspector column: draw the footprint on the ground (corners land at the foot
  of nearby buildings and snap to their corners; Enter, Backspace, Esc), then level of
  detail, roof, heights with a live preview. Roofs a footprint cannot take are disabled with
  the reason; a nearly rectangular outline can be squared in one click. New buildings are
  listed in the inspector until committed, each with Remove, and the bar counts them; a
  click on one shows it in the 3D view, so a reviewer sees what they are about to commit.
- Import from Blender (M3, 2026-12-04): "Import from Blender…" (tool bar, <kbd>I</kbd>)
  picks a package; a panel in the inspector column (no modal, since R6) shows its source and,
  per object, what it becomes in plain words ("1,727 wall, 685 roof and 630 overhang
  underside triangles; open, so surfaces only"), with an identifier and level of detail
  folded away to change, or the object to leave out. Nothing is written until "Import"; then
  the new change set opens and the 3D view flies to the building. A package that cannot be
  imported says why, point by point. Esc or Cancel closes the panel.
- Import footprints (M2, 2026-12-04): the same tool, now "Import from Blender or GeoJSON…",
  takes a GeoJSON file of footprints. The panel says what each polygon becomes (an LoD 1
  block, courtyards kept), lists the ones that cannot be imported with the reason (a point,
  a courtyard touching the outline),
  offers the file's numeric properties as the height, each with its range ("From “height”
  (9.5 m–21.5 m, 5 of 6)") or one height for all, and asks for the ground only where the
  file has none, suggesting it from the buildings nearby. Footprints without a height are
  shown and left out. Imported buildings open in the inspector like drawn ones, with
  Reshape.

- Tool bar (R2, 2026-12-04): the 3D view's tools sit in one tool bar at its top left, in
  three groups (select, new building, import · frame the selection, show the whole area ·
  keys), drawn from one icon set (`apps/web/src/icons.tsx`). Each tool names itself and its
  key in a tooltip, and says why when it cannot be used ("Select a feature first"). Single
  keys work anywhere except where you type: <kbd>V</kbd> <kbd>B</kbd> <kbd>I</kbd>
  <kbd>F</kbd> <kbd>A</kbd> <kbd>N</kbd> <kbd>?</kbd>; <kbd>?</kbd> opens the sheet of keys
  and gestures, Esc closes it. The compass stays at the bottom right.

- New land use area (M4, 2026-12-04): a tool beside New building (<kbd>L</kbd>): draw the
  outline on the ground, then choose a level of detail among those the class has in the
  registry and the height of the flat area (the lowest corner by default), with a live
  preview; it joins the change set like a new building.

- Narrow windows (R7, 2026-12-04): under 900 px the panels stack and the change-set bar
  wraps instead of widening the page; panel headings keep their "?" and switches aligned.
  Revised 2026-12-04: at 800 × 600 the 3D view was below the fold, 240 px high. Now the
  side panels give way instead (at most 28% of the window each, the model panel not below
  260 px), so three columns hold down to 720 px with the view in the middle; below that the
  panels stack with the 3D view first. The bar's "Resume…" list no longer takes the width of
  its longest intent.

- Help where you are (R6, 2026-12-04): the Model, Inspector and bottom panels each have a
  "?" that opens the help at what that panel does; the 3D view's keys sheet links to its own
  entry. The help has a search box over the parts of the editor, the words EPSq uses and
  the keys, and says when nothing matches. Import is an inline panel, its identifiers and
  levels of detail folded as advanced options.

- Inspector as a schema (R5, 2026-12-04): a feature reads under four headings: what it is
  (name and class), Attributes, Geometry and parts (geometries, contained features such as
  building parts, the extent) and Where it comes from (provenance, identifiers folded). What
  holds geometry or contained features is told by the stored data, not by class names.
  Unset optional properties stay in "Add a property…", required ones first; missing required
  ones are named under the attributes, each one click from its editor.

- Layers (R4, 2026-12-04): each class in the model panel is a layer of the 3D view, with its
  count, an eye to show or hide it and, when there are several classes, a button to show it
  alone (pressed again, every class returns). A hidden class reads muted in the list; "Show
  every class" is a command while any is hidden. Drafts stay visible whatever is hidden.

- Commands (R3, 2026-12-04): ⌘K / Ctrl+K (the "Commands" button in the bar) finds every
  command the editor offers at that moment by name, with its key, and says why one cannot
  run; Enter runs it. "Ask EPSq" is the last entry and is the only part that needs a
  language model. The Help lists every key on one sheet, built from the same commands.

- Completeness (M2, 2026-12-04): the inspector says which properties the project's profile
  requires and the feature lacks, each one click from its editor; required properties come
  first when adding one. A Completeness tab counts what the whole model lacks, per class and
  property, with "Fill in the missing" opening a bulk edit already set to those features.
  Findings and rule messages use plain labels ("Roof type is missing…"); CityGML names stay
  in the details.

- Start in the city (R8, 2026-12-04; `revision-plan.md`): the editor opens on the area where
  the camera last stopped, or around the model's first feature, instead of an empty view. The
  model panel finds features by name or identifier (<kbd>/</kbd>, any class), lists named
  features first with their identifier beside them, 200 at a time with "Show more", and
  reveals a feature selected in the 3D view. A status bar shows what the view holds, what is
  selected and the pointer's x, y, z in the database CRS. Side panels resize by their edge
  (drag or arrow keys, double-click resets) and, like the bottom panel, fold away
  (<kbd>[</kbd>, <kbd>]</kbd>); widths and folds are kept. Esc clears the selection once
  nothing nearer needs it, and cancels a new feature in either step. Codes no registered
  code list defines say so. The "CityGML names" switch moved into the help.

- Drawing you can trust (R9, first part, 2026-12-04): while an outline is drawn, a strip at
  the foot of the 3D view names the tool, its step and corner count, and the keys that help
  now; its problems show there too, so the inspector keeps only buttons and, in step 2, the
  parameters. Each edge carries its length (0.01 m) and the outline its area; a mark shows
  when the pointer snaps to a building corner (square), closes the outline (ring) or follows
  Shift, which keeps the next edge at a right angle or parallel to the last one (the first
  edge east–west or north–south). Typing a number and Enter puts the next corner that far
  towards the pointer, so a 12 × 8 m footprint needs no pixel hunting. The rubber band
  follows every frame; snapping looks up building corners by 10 m cell instead of scanning
  every vertex. <kbd>T</kbd> (tool bar) looks straight down, north up. A land use area's level
  of detail is folded away, LoD 1 by default. An edge that would cross the outline turns the
  sketch red and says so beside its length, before the click.
- No dead ends (R10, first part, 2026-12-04): with no change set open, New building, New land
  use area and the inspector's "Start a change set to edit" no longer stop at a disabled
  control: EPSq asks what the change is for (since 2026-12-07 in a dialog), starts the change
  set and goes on with what was asked. Codes no registered code list defines read "code list unknown".
- New features are features (R10, second part, 2026-12-04): a building or area added to the
  change set is picked in the 3D view like any other (the nearest hit wins, so a draft in
  front of a building is the one clicked) and shows in the selection colour. Adding selects
  it, so its attributes, with the profile's missing ones, are the next thing in the
  inspector, edited as on any feature; Shape lists what the tool was given (outline, roof,
  heights, level of detail), **Reshape** reopens the tool on those inputs and replaces the
  creation, keeping its attributes, and **Remove from change set** drops it with its edits
  (before, those edits stayed in the journal and the commit refused them). On commit the
  committed feature stays selected. Attributes are set after Add rather than in the tool:
  one place to edit attributes, and the tool stays about geometry.
- The change set has a home (R11, 2026-12-04): the left panel has a **Change set** tab beside
  **Model**. It lists the changes by feature, each property with its new value and Undo, and
  the new features with Remove; then the findings, where a missing source offers "Add a
  source…"; then the sources; then the review, where Commit says why it is not yet possible.
  Validation runs after every operation and every source added, so nobody presses Validate.
  <kbd>⌘Z</kbd> and <kbd>⇧⌘Z</kbd> undo and redo by appending compensating operations; the
  journal keeps both. The bar shrinks to the change set's name, its counts and one primary
  action, **Review and commit**.
- The selection is the hub (R12, 2026-12-04): **Navigate** (<kbd>H</kbd>) and **Select**
  (<kbd>V</kbd>) in the tool bar; in Select a drag draws a box, Alt switches while held,
  Shift+click and Shift+box add or take out, <kbd>⌘A</kbd> selects every feature shown. The
  tree takes Shift+click too, a search offers "Select all N found", and each line of
  **Missing** (in the Model tab) selects the features that lack it. Several selected features
  get one inspector: what they are, the values they share in this change set with Undo, and a
  property to set on all of them, required ones first. Versions moved into the single-feature
  inspector; Bulk edit and the bottom panel are gone.
- A tool bar that scales (R13, 2026-12-04): the tool bar runs down the view's left edge.
  The tools that make features share one slot, showing the last used; its corner mark opens
  the list with each tool's key, so the next creation tool adds a line, not a button. The
  selection and the feature under the pointer are tinted, keeping their form readable, and a
  label names the hovered feature. <kbd>⌘K</kbd> also finds features by name or objectid and
  flies to them.
- A visual system with room (R14, 2026-12-04, `revision-plan-2.md`): Material Design Icons
  behind `Icon`, named by meaning; panels, rows and the tool bar on a wider spacing scale;
  eight module colours with a tint each, contrast-tested in both themes.
- The model explains itself (R15, 2026-12-04): every class has a face (an icon on its
  module's tint, ADR-0016); CityGML names, when on, are chips in their module's colour; the
  Model panel groups classes by module ("Buildings", "Vegetation"…); the inspector quotes the
  OGC definition and links to the class's entry in OGC 20-010, and each property to the class
  that declares it.
- An inspector you can read (R16, 2026-12-04): a header card (face, name or "Unnamed …", what
  contains it, frame and copy link, status chips), then sections that fold and remember it,
  each with a "?" that says what it holds: About this class (folded), Attributes as a property
  sheet with actions on hover and an ⓘ for definition, origin and standard, the data
  provider's own attributes apart, Structure and shape (parts, geometry, size), History.
- More things to make (R17, 2026-12-04): the creation slot lists nine tools grouped by
  module, each with its face and key: building (<kbd>B</kbd>); five areas drawn as an
  outline, land use (<kbd>L</kbd>), plant cover (<kbd>G</kbd>), water body (<kbd>W</kbd>),
  square (<kbd>Q</kbd>) and road (<kbd>R</kbd>), each at the lowest LoD its class has (LoD 0
  for spaces); and three placed with a click, tree or plant (<kbd>E</kbd>), city furniture
  (<kbd>U</kbd>) and other object (<kbd>O</kbd>). A point tool asks for sizes from presets
  (broadleaf, conifer, young tree, shrub; bench, bin, bollard, lamp post, sign, shelter,
  kiosk, fountain), previews the solid, adds it with <kbd>Enter</kbd> and stays on for the
  next, keeping the sizes, until Esc. A tree's sizes are also its `veg:height`,
  `veg:trunkDiameter` and `veg:crownDiameter`. Every tool's panel starts with the class's face.
- Selection across levels (R19, 2026-12-04): a building part or a surface chosen in the
  inspector now lights up alone in the 3D view and is framed; before, the view knew only
  top-level features and showed nothing. Building parts are no longer drawn twice (their
  surfaces and their stored solid). In the view a second click on the selection goes into
  the part or surface under the pointer, ⌘-click goes straight to the surface, hover shows
  what a click would select, and findings tint the surface they name; Esc goes back up. The
  inspector shows the whole path, "Part of Building › Building part".
- Find (roadmap R1, 2026-12-05): the search box finds by identifier (objectid or
  `identifier`, typed whole since 2026-12-06) as well as any part of a name, and when
  nothing matches it says so; its filter button (count of filters on) opens a class,
  attribute conditions and "Only in the area the 3D view shows". Attributes are read from the
  data, generic ones included, with parts of a value (`Height › Value`), numbers compared by
  size and a value list when there are few (codes labelled from the profile's code list).
  Results give the total, a page at a time, and Select all (up to one change's 10,000), which
  makes them the selection for the inspector and bulk edit. Checked on the dev data, read-only
  role, 800 × 600 dark: gable roofs in the view, 21 found, all selected and lit in the view.
- Read-only database (roadmap R1, 2026-12-05): the change-set bar says why nothing can be
  edited, from the database role's privileges ("the database role epsq_reader may not write
  citydb.feature and 17 other objects"), and the tools that write say the same.
- Parts and surfaces, then a block (roadmap R1, 2026-12-06): in Structure and shape, a
  summary chip ("3 roofs", "12 walls") selects those surfaces, lit in the 3D view. Several
  features selected show what the profile finds missing in them ("Roof type · 1 of 3
  missing", a click narrows the selection to those), the read-only reason in place of an
  empty "Set on all of them", and the features themselves, each a click to select it alone.
  A code type's value reads "code list unknown" only when it is a code: a name without a code
  space is a plain name (GML 3.2.1, gml:CodeType). Checked on the Berlin tile, read-only role,
  dark and light: a court's part, its 3 roofs, the block boxed in the top view, 3 buildings.
- The Berlin Mitte case (roadmap R2, 2026-12-06): its assignment done through the editor on
  a clean case stack, 1400 × 900 dark, as `docs/tutorial/berlin-mitte.md` describes it. Found
  and fixed: a committed part's height summarised by its references instead of its value
  (the copy's rows were out of order), and the Change set panel widened by a long source
  title in "Add a recorded source…" and by the commit question, and the footprint import
  leaving the building unnamed though the file names it.
  Then the court's roof type, recorded on its parts as in all of Berlin's data, stopped
  being "missing": a building with parts is complete when every part has the property, and
  its inspector reads "Missing on N of M parts", selecting them, when some lack it.
- The case in the editor (roadmap R2 step 3, 2026-12-06): where the case's stack runs, the
  welcome and Getting started name the case, say where its tutorial is and list its steps,
  done (accent check) or to do (empty ring), with the state also in words for screen readers.
  Checked at 800 × 600 in both themes: the welcome grew taller than the view, so it now
  scrolls within it; the check took 0.9 s (JIT, and every property of the model copied), now
  80 ms.
- Review of 2026-12-07 (after groups), light and dark, keyboard only, 1100 × 720: two tools
  shared G (group and plant cover), so G ran whichever came first; the group tool is now K,
  and the app reports in the console any key two commands claim. The keys sheet ran off a
  short view and could not scroll; it now scrolls within it. The tool bar moves the focus
  with the arrow keys, Home and End. A rejected change set still said "Blocks commit", asked
  for a source and counted a problem in the bar; its findings now read as no longer applying
  and the bar counts none. New features in the change set's list read by the name they were
  given ("New group “Spree bank”"); rule IDs beside findings show with the CityGML names.
  Then a tool or an edit that needs a change set asks for it in a dialog over the screen,
  where one already started can also be chosen: asked in the inspector column it went
  unnoticed beside a 3D view that did nothing, and with the column folded it was not asked at
  all. A global "change set mode" was weighed and left out: the guidelines keep one screen
  with no modes, and tools stay visible, saying what they need, rather than appear only in
  a mode. "Code list unknown" now says why: the data names no code list, nor does the profile.

- Review of 2026-12-09 (the tools), dark, 1280 × 800, by using every tool: the bar could not
  tell an unavailable tool from a ready one, and dimmed the tool under way like an unavailable
  one; a key or a click on an unavailable tool did nothing visible. Only the drawing tools
  spoke over the 3D view: a split, a roof correction, a merge, a group or windows and doors
  waited in the inspector in silence, and adding a part to a building stopped on a
  confirmation there before the footprint could be drawn. A click beside the target selected
  another feature while a tool was open, which left the tool and the selection apart (adding
  a part ended at once). Now every tool has one guide over the view (step, next action and
  where, keys, problems, how it ended); the bar shows ready, under way, waiting in the
  inspector, problem and unavailable; unavailable tools say why when pressed; a click in the
  view goes to the tool under way and never changes the selection; adding a part draws at
  once and says what moves to the first part. Esc ends every tool, the group tool included,
  and Enter adds for every tool that has a valid result.

## Gaps, in order of impact

The gaps found on 2026-12-04 after M4.4, and the phases that close them (R8–R13), are in
`revision-plan.md`.

| #   | Gap                                                                                                          | Guideline                      | Plan |
| --- | ------------------------------------------------------------------------------------------------------------ | ------------------------------ | ---- |
| 1   | ~~The 3D view is flat-lit, edgeless and floating~~: done in U3 (above). Findings in the view remain (gap 3). | The 3D view                    | U3 ✓ |
| 2   | ~~CityGML names as prominent as labels; no first-run guidance~~: done in U4 (above).                         | For people new to CityGML      | U4 ✓ |
| 3   | ~~Findings only in the bottom list; provenance of a value not one click away~~: done in U5 (above).          | Interaction rules 3 and 4      | U5 ✓ |
| 4   | ~~No product identity; contrast not checked~~: done in U6 (above).                                           | Visual language, accessibility | U6 ✓ |
| 5   | ~~The ⌘K hint promises a command bar that does not exist yet~~: done in M3 and R3 (above).                   | Interaction rule 6             | R3 ✓ |

To remove a feature already in the model, select one top-level feature and choose
**Remove from model…** in the Inspector or command bar. Review the proposal in the
Change set panel and undo it there if needed. Commit ends the selected version and
everything it contains. If a surviving feature still refers to any of them, the editor
names the reference owner and keeps the change set open. After commit, the removal
entry opens the ended version and its history.
