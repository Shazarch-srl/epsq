# Editor revision plan (R8–R13)

An analysis of the editor as it stands after M4.4 and R7, and the plan for its next major
revision, panels and map tools together. Measured against `guidelines.md` and principles 3, 6,
7 and 8. Reviewed 2026-12-04 on the dev stack (5,786 Berlin LoD 2 buildings), dark and light
themes, 1280 × 800 and 1440 × 900, by reading `apps/web/src` and by using the editor: selecting
from the tree, resuming a draft change set, drawing a land use outline, the bottom panel's tabs,
the command bar.

`review.md` keeps recording what is done; this file is the plan. When a phase lands, its part
moves to `review.md` and the guidelines change with it.

## The diagnosis in brief

The editor reads features well. It does not yet feel like an editor, for six reasons:

1. **The map tools speak from the wrong place.** Drawing happens in the 3D view; everything
   the tool says (steps, corner count, keys, problems, parameters) is in the inspector column,
   300 px away from the pointer. The view itself shows a thin line and small squares: no
   lengths, no area, no angle, no sign that a corner snapped, nothing that says "click here to
   close".
2. **There is no selection to work on.** Selection is one feature. Bulk editing is a separate
   tab driven by its own query; the tree, the 3D view and "Fill in the missing" cannot hand it a
   set of features. Interaction rule 7 ("any property edit works on a selection; any selection
   can come from a query") is met by a side door.
3. **The change set has no home.** It is the core concept, yet its parts are spread over the bar
   (counts and four buttons of equal weight), the inspector ("New in this change set") and the
   bottom panel (findings, sources). Nobody can see the list of changes before committing.
   Validation is a button, while `architecture/validation.md` says it is continuous.
4. **New features are second-class.** Something drawn in this change set cannot be selected,
   inspected, given attributes or reshaped; it is listed as "Land use 1" with Show and Remove.
5. **The panels are rigid and scoped by accident.** Fixed 300 px side panels, a fixed 200 px
   bottom panel that is empty most of the time, no resizing or collapsing. The bottom panel's
   five tabs mix four scopes: the change set (Findings, Sources), the selected feature
   (History), the whole model (Completeness) and a tool (Bulk edit).
6. **The first minute is empty.** The 3D view shows nothing until a feature is picked from a
   list of 5,786 identifiers (`DEBE00YY16F0000C`…), of which the tree shows the first 50, with
   no search.

## Findings

Severity: **high** blocks or misleads a common task; **medium** slows it or breaks a guideline;
**low** is polish.

### A. Map tools and the 3D view

| #   | What we see                                                                                                                                                                                                                     | Where                                   | Guideline                   | Sev.   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | --------------------------- | ------ |
| A1  | While drawing, no live dimensions: segment lengths, outline area, angle at the corner are unknown until step 2.                                                                                                                 | `three-viewport.ts` `drawSketch`        | Language (units, precision) | high   |
| A2  | Snapping is silent: a corner that lands on a building corner looks the same as one that does not; closing the outline has no hint.                                                                                              | `three-viewport.ts:404` `groundPoint`   | Precise instrument          | high   |
| A3  | No constraints: no right angle or parallel to the previous edge, no typed length, no typed coordinates. "Square the corners" repairs after the fact what a constraint would give while drawing.                                 | `new-building.tsx` `squareCorners`      | Valid by construction       | high   |
| A4  | Drawing has no keyboard path: corners can only come from a click.                                                                                                                                                               | `ViewportPanel.tsx`                     | Accessibility, rule 6       | high   |
| A5  | The tool's instructions, problems and parameters live in the inspector column; the view says nothing.                                                                                                                           | `App.tsx:111`, `new-building.tsx`       | Help where you are          | high   |
| A6  | The rubber band follows the pointer after a 40 ms timer, and every move scans every vertex of up to 3,000 buildings, allocating a vector per vertex.                                                                            | `three-viewport.ts:430`, `:450`, `:504` | Fast and calm               | medium |
| A7  | Esc cancels while drawing, not in step 2; in step 2 only the Cancel link does.                                                                                                                                                  | `ViewportPanel.tsx:170`                 | Predictable                 | medium |
| A8  | "Select" (V) does nothing except cancel a drawing; there is no add-to-selection, no box selection.                                                                                                                              | `ViewportPanel.tsx:272`                 | Rule 7                      | medium |
| A9  | Features drawn in the change set are "drawn apart and never picked".                                                                                                                                                            | `viewport.ts` `showDrafts`              | Reversible until commit     | high   |
| A10 | The tool bar grows by one icon per creation tool. M4 still has five modules to come (transportation, vegetation, water, relief, city furniture): the flat row will not hold, and the house and parcel icons already look alike. | `ViewportPanel.tsx:265`, `icons.tsx`    | One icon, one meaning       | medium |
| A11 | Drawing in an oblique view is imprecise; there is no top (plan) view to draw in.                                                                                                                                                | `three-viewport.ts`                     | Precise instrument          | medium |
| A12 | Selection paints the feature flat blue, hiding its form; hover changes colour but never says what is under the pointer.                                                                                                         | `three-viewport.ts` `repaint`           | Readable form               | low    |
| A13 | In the light theme, walls of the Berlin data show diagonal triangulation seams as edges.                                                                                                                                        | `three-viewport.ts` (`EDGE_ANGLE`)      | Calm, crisp edges           | low    |
| A14 | Area parameters ask for a level of detail first (LoD 1/2/3 for a flat area): an expert choice in the first view of a task.                                                                                                      | `new-building.tsx` `NewAreaPanel`       | Simple first, depth nested  | low    |

### B. Panels

| #   | What we see                                                                                                                                                | Where                                   | Guideline                       | Sev.   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------- | ------ |
| B1  | The 3D view is empty until a feature is picked; the welcome sits over nothing.                                                                             | `ViewportPanel.tsx:444`                 | First run teaches the next step | high   |
| B2  | The tree lists identifiers, 50 per class, with no search; a building picked in the view is not revealed in the tree; building parts and drafts are absent. | `ModelTree.tsx:10`                      | Layers and classes at hand      | high   |
| B3  | The bottom panel takes 200 px of height whatever it holds, and mixes four scopes in five tabs.                                                             | `app.css:20`, `BottomPanel.tsx`         | Less is more                    | high   |
| B4  | Bulk edit is a query form in a tab, apart from the selection, the inspector and the tree.                                                                  | `BulkEdit.tsx`                          | Rule 7                          | high   |
| B5  | Panels cannot be resized or collapsed; there is no way to give the 3D view the whole window.                                                               | `app.css`, `tokens.css` `--panel-width` | Professional tool               | medium |
| B6  | Codes whose code list is unknown show raw (`Function 51009_1750`, `Roof type 1000`) without saying why.                                                    | `Inspector.tsx` values                  | Codes with their meaning        | medium |
| B7  | Every property carries an "Edit" link; nested values (Height: value, status, low and high reference) take eight lines.                                     | `Inspector.tsx:303`                     | Attributes read as a schema     | medium |
| B8  | "New in this change set" sits above the selected feature, so the inspector shows two unrelated things.                                                     | `App.tsx:114`                           | One screen, clear scopes        | medium |
| B9  | The "CityGML names" switch is a global setting placed in the inspector heading.                                                                            | `App.tsx:107`                           | Advanced options nested         | low    |
| B10 | History of the selected feature is in the bottom panel, away from the feature.                                                                             | `BottomPanel.tsx`                       | Provenance one click away       | low    |
| B11 | The command bar finds commands but not features: typing a building's name finds nothing.                                                                   | `CommandBar.tsx`                        | Rule 6                          | medium |

### C. The change set flow

| #   | What we see                                                                                                                                                                      | Where                                | Guideline                    | Sev.   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ---------------------------- | ------ |
| C1  | Validation runs only on "Validate"; `architecture/validation.md` says it runs after every operation. Commit stays disabled until someone presses a button they had no reason to. | `ChangeSetBar.tsx`, `validation.md`  | Principle 3                  | high   |
| C2  | No list of what the change set changes; the commit confirmation counts features ("Commit 1 new feature?") and that is all the review there is.                                   | `ChangeSetBar.tsx`                   | Principle 7, earn trust      | high   |
| C3  | Dead ends: without a change set, New building, New land use area and every Edit are disabled with "Start or resume a change set", instead of offering to start one there.        | `ViewportPanel.tsx`, `Inspector.tsx` | Messages say what to do next | medium |
| C4  | "This change set has no source" blocks commit, but the finding has no action; the fix is in another tab.                                                                         | `BottomPanel.tsx` findings           | Messages say what to do next | medium |
| C5  | No ⌘Z: undo exists per property ("Undo") and per new feature ("Remove"), not as the last action.                                                                                 | `commands.tsx`                       | Reversible until commit      | medium |
| C6  | "Resume…" is a native select listing intent, status and author; no date, no size, and it stretches across the bar.                                                               | `ChangeSetBar.tsx` `NoChangeSet`     | Professional tool            | low    |
| C7  | The bar gives Validate, Commit…, Discard… and Close the same weight.                                                                                                             | `ChangeSetBar.tsx`                   | One obvious way              | low    |

## The target design

### Five rules for the revision

1. **The selection is the hub.** What is selected (one feature, many, or the feature being
   made) is what the inspector shows and what edits apply to. Tree, 3D view, search,
   completeness and findings all produce selections.
2. **One home per scope.** Model (what exists) on the left; the change set (what I am doing)
   on the left too, as a second tab; the selection (what I am looking at) on the right; the
   tool (what I am doing now) in the 3D view.
3. **Tools speak where the pointer is.** Steps, measures, snaps and keys show in the view and
   in a tool strip over it; the inspector holds only the parameters of what is being made.
4. **No dead ends.** A disabled control is the last resort. If a change set is needed, the
   control offers to start one, in place.
5. **New features are features.** What is drawn in a change set is selected, inspected,
   given attributes and reshaped like anything else, marked "new" until committed.

### Layout

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Gromatica · ● draft · Update roofs, block 12 ▾ · 4 changes · 1 problem   │
│                                       [Review and commit]   ⌘K    ?      │
├──────────────┬─────────────────────────────────────────┬─────────────────┤
│ Model|Change │ ┌─────────────────────────────────────┐ │ Inspector       │
│ Search…      │ │ New building · corner 3 · ⇧ 90°     │ │ one feature,    │
│              │ │ type a length · Enter · Esc         │ │ many, or the    │
│ Layers       │ └─────────────────────────────────────┘ │ one being made  │
│  Building  ◉ │ ▣                                       │                 │
│  ▸ features  │ ⌂▾           12.40 m                    │ What it is      │
│              │ ⇩       ┌───────────┐                   │ Shape           │
│ Missing      │ ─       │  86.2 m²  │ 7.85 m            │ Attributes      │
│  Function  2 │ ⛶       └───────────┘                   │ Versions        │
│              │ ?                                 ⌖     │                 │
├──────────────┴─────────────────────────────────────────┴─────────────────┤
│ 425 in area · 2 selected · E 392418.27 N 5819504.12 h 34.80 · corner     │
└──────────────────────────────────────────────────────────────────────────┘
```

- **Bar**: brand; the change-set chip (status, intent, a menu to resume, rename, close or
  discard); a one-line progress ("4 changes · 1 problem"); one primary action, **Review and
  commit**; the command bar; help. Validate, Discard and Close leave the bar for the menu and
  the review.
- **Left panel**, two tabs, resizable and collapsible:
  - **Model**: a search box over names, identifiers and values; the layers (classes with count,
    eye, isolate; drafts and context tiles as layers too); the features of an expanded class,
    names first, identifier as secondary text, listed 200 at a time with "Show more" instead
    of "first 50", parts as children, the selection revealed; **Missing**, the completeness counts, each a click that
    selects the features that lack the property.
  - **Change set**: the changes grouped by feature (property before → after, new features),
    each with undo; the findings, each with its fix ("Add a source…", "Set the roof type…");
    the sources; the review that ends in Commit.
- **Inspector**, resizable and collapsible, shows the selection: one feature (as now, with
  Versions as a section instead of the History tab), several (common values, "mixed" where
  they differ: setting a value sets it on all, which is the bulk edit), or the feature being
  made (Shape, Attributes, then Add).
- **3D view**: a vertical tool bar on its left edge, the tool strip at its top while a tool is
  active, the compass and legend as now.
- **Status bar** (24 px) replaces the bottom panel: area load, selection count, pointer
  coordinates and height in the database CRS, the CRS, the active snap.

The bottom panel goes: Findings and Sources to the change-set tab, History to the inspector,
Completeness to the model tab, Bulk edit to the multi-selection inspector.

### Map tools

**One lifecycle for every tool.** A tool is a small state machine the view and panels share:
`idle → placing → shaping → added`. Today `useNewBuilding` holds two tools in one hook with a
`kind` switch; each new M4 tool would add a branch. A tool declares its class (from
`@gromatica/geometry`, so the UI still names none), its steps, its constraints and its
parameter form; the tool strip, the keys and the inspector form come from that declaration.

**On-canvas feedback while placing.**

- The rubber band follows every pointer frame (requestAnimationFrame, not a timer), with the
  current segment's length and the angle to the previous edge beside it, in metres to 0.01.
- A filled, translucent outline with its area once there are three corners.
- Snap glyphs: a square on a building corner, a triangle on an edge, a perpendicular mark for
  a right angle, a ring on the first corner meaning "click to close". The status bar names
  the snap ("snap: corner").
- An edge that would cross the outline turns error-coloured before the click, with the reason
  in the tool strip.
- Snapping looks up a spatial grid built once per area load, not every vertex per move.

**Constraints and typed values.**

- Shift holds the next edge at a right angle or parallel to the previous one.
- Typing a number while placing sets the current segment's length; Tab moves to its angle;
  Enter puts the corner down. A "Type coordinates" option in the tool strip takes `E, N` pairs.
  This is also the keyboard path for drawing.
- **Top view** (<kbd>T</kbd>): plan view looking straight down, north up; tools may offer it
  on start.

**Shaping in the view as well as in the form.** In step 2 the preview gets handles: drag the
eaves or ridge arrow to change the height, the value in the inspector follows, and the
reverse.

**Esc, one ladder.** Esc closes the innermost thing: a popup, then the tool step (back to
placing), then the tool, then the selection. Backspace removes the last corner while placing.

**The tool bar scales by class.** Vertical, on the view's left edge, groups as now: select ·
create · import · view (frame, whole area, top view) · keys. Creation becomes one slot that
shows the last used creation tool, with a small corner mark opening the list of what can be
made (building, land use area, and each M4 tool as it lands), grouped by module in plain
words. Each entry keeps its key (B, L…), so nothing is hidden behind the menu; the command bar
lists every one. The slot replaces separate icons when the third creation tool arrives.

**Selection tools.** Two pointer modes (decision 1 below): Navigate, where dragging turns
the view, and Select, where dragging draws a box; Alt switches between them while held. A
click selects in both; Shift+click and Shift+box add or remove; ⌘A selects every shown
feature; Esc clears. Selected features keep their shading under a tint and get an outline;
hover outlines and, after a rest, labels the feature (name · class).

**Drafts are pickable.** A new feature in the change set is picked like any other; the
inspector shows its class, its shape (the tool's inputs, kept by the operation's generator)
and its attributes. **Reshape** reopens the tool with those inputs and replaces the creation
(a later `create-feature` with the same objectid replaces the earlier one); **Remove** drops
it. Attributes on a new feature are `set-property` operations on its objectid, which commit
carries; removing the feature drops them with it.

### Panels in detail

- **Inspector**: values are edited in place (click the value, Enter saves, Esc cancels, Tab to
  the next); the Edit affordance shows on hover and focus only. Nested values read on one line
  ("7.13 m · measured · lowest ground point to top of construction"), expanding on demand. A
  code without a known code list says so ("51009_1750 · code list unknown") with a link to the
  help on code spaces. A sticky header keeps name, class and actions (frame, copy link,
  versions) in view. Sections fold and remember it.
- **CityGML names**: a command and a setting in the help menu, not a switch in one panel.
- **Command bar**: finds features too ("Go to …"), groups results (commands, features, help),
  remembers recent commands.
- **Change set start**: wherever a change set is needed, the control expands in place:
  "What is this change for? [ … ] Source [ optional ] Start". The new change set opens and the
  action the person asked for continues.

## Phases

Each phase is one PR, like R1–R7, and ends with a check done in the editor, light and dark,
keyboard only, 800 × 600 and 1280 × 800.

| Phase | Name                           | Delivers                                                                                                                                                                                                                                                                   | Closes                 | Exit check                                                                                                                                              |
| ----- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R8    | Start in the city              | First load shows the last camera or the model's first feature; model search; tree paged, names first, selection revealed; status bar (load, pointer coordinates, CRS); resizable, collapsible panels (sizes kept); unknown codes say why; Esc ladder; CityGML names moved. | A7, B1, B2, B5, B6, B9 | Open the editor cold: buildings are visible within 2 s; find "Stadtbahnviadukt" by typing; click a building in the view and see it in the tree.         |
| R9    | Drawing you can trust          | Tool lifecycle shared by both tools; tool strip; live lengths, angles, area; snap glyphs and grid index; Shift right angle; typed lengths and coordinates; top view; level of detail folded as an advanced option.                                                         | A1–A6, A11, A14        | Draw a 12 × 8 m rectangle by keyboard alone; draw an L-shape snapped to a neighbour's corners with Shift; cursor stays smooth on a 3,000-building area. |
| R10   | New features are features      | Drafts pickable; inspector for the feature being made (Shape, Attributes, Add); Reshape and Remove; attributes on new features (server check first); height handles; in-place change-set start from tools and Edit.                                                        | A9, B8, C3             | Make a building, give it a function and roof type before adding, reshape it after adding, commit: zero completeness warnings.                           |
| R11   | The change set has a home      | Change-set tab (changes by feature with undo, findings with fixes, sources, review and commit); validation after every operation; ⌘Z / ⇧⌘Z as compensating operations; slim bar with chip, progress and one primary action.                                                | C1, C2, C4–C7          | Edit three features and add one, undo the last two with ⌘Z, add a source from the finding, review the list, commit without pressing Validate.           |
| R12   | The selection is the hub       | Navigate and Select modes, Shift+click, box selection, ⌘A; tree multi-select; search "select all matching"; Missing selects; inspector for many features (mixed values) replaces Bulk edit; Versions in the inspector; bottom panel removed.                               | A8, B3, B4, B10        | Fill the 2 missing functions from "Missing" in four clicks; set a roof type on 30 boxed buildings; no task needs the old bottom panel.                  |
| R13   | A tool bar that scales, polish | Vertical tool bar with the creation slot; distinct icons; selection tint and outline; hover label; edges from polygon outlines rather than triangle angles; command bar finds features.                                                                                    | A10, A12, A13, B7, B11 | A third creation tool joins without a new tool bar row; light-theme walls show no triangle seams; "Go to Stadtbahnviadukt" from ⌘K.                     |

Status (2026-12-04, see `review.md`): R8 done, except building parts in the tree. R9 done
except typed coordinates and a shared tool lifecycle; the strip sits at the foot of the view,
clear of the tool bar. R10 done except height handles: drafts are picked, Add selects the new
feature, whose inspector edits its attributes and offers Reshape and Remove. Attributes are
set right after Add, in the feature's own inspector, not inside the tool. R11 done; validation
runs on the whole change set each time (affected features only waits until the budget is
missed). R12 done except mixed values in the many-feature inspector (it shows shared values
and sets on all) and Shift+drag, which still pans in Navigate. R13 done except edges from
polygon outlines (A13) and an outline on the selection (it is tinted only).

R8 first because every later phase is used through it; R9 before R10 because drafts reuse the
tool lifecycle; R11 before R12 because the multi-selection inspector writes into the change-set
tab's list. R13 can split up and ride along with the M4 tools.

## Decisions

1. **Box selection gesture (R12). Decided 2026-12-04:** two pointer modes in the tool bar,
   as in design and GIS tools. **Navigate** (<kbd>H</kbd>, the default): dragging turns the
   view. **Select** (<kbd>V</kbd>): dragging draws a selection box. In both, a click selects,
   Shift adds to or removes from the selection, right-drag pans and the wheel zooms; holding
   Alt (Option) switches to the other mode for as long as it is held. Shift keeps one meaning
   everywhere ("add to the selection"), so it cannot be the switch; Shift+drag stops panning.
2. **Undo semantics (R11).** The journal is append-only (`architecture/data-reliability.md`),
   so ⌘Z appends a compensating operation (`revert-property`, `revert-creation`, or
   `set-property` with the previous draft value) and redo appends the original again.
   Adopted; no ADR needed, as no invariant changes. The journal then shows undone steps,
   which is honest but longer.
3. **Continuous validation cost (R11).** Adopted: validating after every operation must stay under a
   budget (300 ms for a 500-feature change set, measured in the M1 exit test); above
   it, validate the affected features only, as `validation.md` already describes for the
   browser.
4. **Removing the bottom panel (R12).** Adopted. The alternative, a collapsible drawer,
   keeps a fifth region whose scope is again unclear.

## What this plan leaves out

- Editing the geometry of committed features (move a vertex, split, merge). It is domain work
  (roadmap M2 "split/merge"), and the tool lifecycle of R9 is its foundation.
- A separate measuring tool: live dimensions while drawing and the pointer coordinates in the
  status bar cover the common need. Add one only if people ask.
- Themes beyond light and dark, custom layouts, floating panels.

## Docs to update as phases land

- `guidelines.md`: the layout diagram and regions (R8, R12), the tool bar (R13), the Esc
  ladder and selection keys (R8, R12), "Tools speak where the pointer is" (R9).
- `review.md`: each phase's "what already works" entry.
- `glossary.md`: tool strip, status bar, review (R9–R11).
- `architecture/validation.md`: how continuous validation is triggered (R11).
