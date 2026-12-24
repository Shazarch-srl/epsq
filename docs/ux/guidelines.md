# UX and UI guidelines

EPSq must feel like a precise instrument: calm, predictable, honest. People trust tools that
never surprise them and never hide problems.

It must also feel like a finished product that people want to use and recommend: a curated,
minimal and modern look that still communicates, an interface understood at first sight, and
a 3D view that is a pleasure to look at, navigate and edit. Use plain language so people
can work before they learn CityGML.

## Layout (one screen, no modes to get lost in)

```
┌──────────────────────────────────────────────────────────────────────┐
│ draft · "Update roofs, block 12" · 4 changes · 1 problem [Review and commit] │ ← bar
├────────────┬─────────────────────────────────────────┬───────────────┤
│ Model |    │ ✥                                       │ Inspector |   │
│ Changes    │ ▣   ← tool bar, on the left edge        │ Assistant     │
│ search,    │ ⌂◢                Viewport              │ one feature,  │
│ layers,    │ ⇩                                       │ a new one, or │
│ Missing    │ ⌖ ⛶ ⊤ ?                                 │ several       │
├────────────┴─────────────────────────────────────────┴───────────────┤
│ 420 features in this area · Selected: … · x … y … z … · EPSG:25833  │  ← status bar
└──────────────────────────────────────────────────────────────────────┘
```

- The **change-set bar** is always visible: what you are working on, why, its state, how
  many changes and problems, and one primary action, **Review and commit**.
- Two **panels**, one each side of the 3D view, hold four tabs. On the left, **Model** (what
  exists: search, layers, features, what the profile finds missing) and **Changes** (the open
  change set: the changes, each with Undo, the findings with their fixes, the sources, and
  the review that ends in Commit). On the right, the **Inspector**, which shows the
  selection (one feature with its versions, a feature made in the change set, or several at
  once, where setting a property sets it on all of them) and the tool at work, and the
  **Assistant**, a conversation with the language model whose changes come back as drafts.
- A panel is a row of **columns**, each holding some of the tabs, one in front; it starts
  with one. Each tab has an icon and a name; a narrow column, or one holding three tabs or
  more, names only the tab in front. A dragged tab goes where the column under the pointer
  shows: onto its tabs, into it before the tab it is on; near its left or right edge, into a
  new column on that side; elsewhere, into it last. Its menu (right-click, Shift+F10) offers
  the same: to the other panel, into a column of its own, beside or into another column; the
  command bar has the first two. A column left without tabs goes, a panel without columns
  takes no room, and **Put the panels back as first laid out** restores them. Every tab can
  live on either side, so the Inspector and the Assistant can sit side by side.
- The 3D view keeps at least 360 px: columns narrow alike to fit the window, and when even
  their least width is too much, the panel with the most columns shows them as one, without
  changing what is kept; a wider window puts them back side by side.
- **Nothing takes a tab's place behind the person's back.** What the Assistant selects, or
  what the person clicks, does not bring the Inspector in front of the conversation when the
  two share a column: the tab out of sight carries a dot instead (a new selection, a new
  answer, an answer under way), and the question box says what the Assistant sees. Only a
  tool or an import that needs its fields brings the Inspector in front, as it starts. **Ask
  or find** in the top bar (Ask EPSq) or <kbd>\\</kbd> brings the Assistant in front.
- The **tool bar** runs down the viewport's left edge and holds the tools of the moment, as
  icons with names. There is no bottom panel.
- **Command bar** (⌘K / Ctrl+K) reaches every action. Typing a request and typing a command
  use the same box: Ask EPSq takes the request to the Assistant.
- **Columns** are resized by dragging their edge toward the 3D view (or with the arrow keys
  on it). Each panel has one fold button, at the window's edge, which folds all its columns
  to a rail of their tabs' icons (<kbd>[</kbd> left, <kbd>]</kbd> right; <kbd>\\</kbd> shows
  or hides the Assistant wherever it is), so the 3D view can take the room; the editor
  remembers widths, folds and where each tab is. The **status bar** says what the view
  shows, what is selected and where the pointer is, in the database CRS.
- The editor **opens on the city**: where the camera last stopped, or around the model's
  first feature. Nothing important waits for a pick in a list.

## A professional tool, kept minimal

EPSq should read as high-end, desktop-class software, like the GIS and BIM editors
professionals already know, without their clutter. Minimalism and clarity stay the rules:
every addition passes the checklist at the end of this file.

- **Tools you can see.** A tool bar on the viewport's left edge shows the tools of the current
  context, grouped by what they act on and separated by thin dividers: the pointer (navigate,
  select), what is made or brought in (make a feature, import), the selection (roof, split,
  windows and doors, merge, group), the view (frame, top view, the shape before, heights,
  appearance) and the keys. Tools that make features share one slot, which shows the one under
  way or else the last one used; its corner mark lists them all, each with its key, so the bar
  does not grow with every class. Each is an icon with a tooltip giving its name and shortcut
  on one line (the key never wraps away from the name), and an accessible name; a bar taller
  than the view wraps into a second column. Nothing important lives only in a menu or only
  behind a key. An action on what one feature is, with nothing to draw, such as changing its
  class, sits in the inspector's header beside the class it changes, and only for the
  features it applies to; the command bar reaches it too.
- **Every tool shows its state.** Ready tools look plain. The tool under way is tinted and
  ringed, never dimmed, and its corner carries a dot when its next step waits in the
  inspector, red when it has a problem; its tooltip says so. Unavailable tools are dimmed,
  their tooltip says why, and a click or their key says it again over the 3D view, so a key
  that does nothing never stays silent. While one tool is under way the others are
  unavailable: "First finish “Split”, or press Esc to end it".
- **One icon set.** Material Design Icons (`@mdi/js`), filled glyphs on a 24 px grid in
  `currentColor`, used through `apps/web/src/icons.tsx`, which names each icon by its meaning
  (`frame`, `history`, `tree`…). One icon, one meaning, everywhere; use icons generously
  (tools, sections, actions, classes), but an icon never stands alone where a word is clearer.
- **Layers and classes at hand.** The model panel is also the layer list: each class shows
  its count and can be shown, hidden or isolated in the 3D view in one click; the state is
  visible at a glance. Classes read in plain words, CityGML names on demand.
- **Shortcuts everywhere, and discoverable.** Single keys for frequent tools (H navigate,
  V select, B new building, J add a part to a building, L/G/W/Q/R new land use, plant cover, water, square, road,
  E new tree, U new city furniture, O windows and doors, C correct the roof, S split, M merge,
  K group, I import, F frame selection, A frame the loaded area, T top view, Y the shape before the change, D view appearance, / find a feature, [ and ] fold
  the panels, ? shortcuts), shown in tooltips, in the command bar next to each command, and
  on one shortcut sheet in the help. One key, one command: the app reports a key claimed
  twice. In the tool bar, the arrow keys, Home and End move between tools.
- **Unavailable menu items.** Dim the label and icon and keep the reason available on hover.
  Clicking an unavailable item leaves the menu open.
- **Context menus.** A right-click, Shift+F10 or the Menu key on a feature, in the 3D view or
  the model panel, opens the selection's menu; on a class row, the class's menu. A menu is a
  shortcut: everything in it also lives in the tool bar, the panels or the command bar. It is
  derived, never a list per class: a heading naming the target (its face, name and class),
  then the published commands that place themselves in it, each with its key, in four groups:
  the tools that apply to the selection, the view (frame, layers, the shape before), what the
  inspector shows (findings, versions, the identifier), and Remove from model last. Since the
  heading names the target, each command shows a short label there ("Split", "Frame",
  "Versions"), its full name on hover; rows are denser than the tool bar's menus, like the
  system's own. A tool that applies but cannot run now is dimmed with why. A right-click first selects what a click
  would, but keeps the selection when it is on it; a right-drag still pans, so the menu opens
  only on a short, still click. While a tool is under way, the right-click is the tool's. The
  menu is a WAI-ARIA menu: arrows, Home and End move, Enter runs, a command's key runs it, Esc
  closes it on the ladder and gives the focus back. Elsewhere, such as in text fields, the
  browser keeps its own menu.
- **Esc, one ladder.** Esc closes the innermost thing: a field's edit or a popup first, then
  the keys sheet, then the tool under way; a part or a surface selected goes up to what
  contains it; then the selection clears. A field with no edit of its own to cancel lets go
  of the focus, so the next Esc goes on up the ladder.
- **Selection across levels.** A model is a tree (a building, its parts, their walls and
  roofs), and every level can be selected wherever it is listed or shown. In the 3D view a
  click selects the top-level feature; another click on the selection, separate from a
  double-click, goes one level in, where the pointer is; a click beside the selection, in the
  same container, selects at the same level; ⌘-click (Ctrl-click) goes straight to the
  surface; Alt-click selects what lies behind what a click would select, along the line of
  sight, such as a base seen from above, and each further Alt-click goes on behind. Hover
  shows what a click would select, with Alt what an Alt-click would: a light tint, or inside
  the selection a colour of its own, far from the selection's (toward black in the light
  theme, toward white in the dark), so it always shows on the selection's tint. The
  selection is outlined in its colour and the pointer's target in the target's, the outline
  dashed over a veil where other surfaces hide them, so a target out of sight still shows
  where it is; the veil is one layer however many hidden surfaces lie behind, so what stands
  in front of the selection, such as a part inside its block, keeps its form. The inspector
  names the whole path ("Part of Building › Building part"), each step one click away; Esc
  goes up one step. A box and ⌘A select top-level features.
- **Two pointer modes, one meaning for Shift.** In Navigate (H) a drag turns the view; in
  Select (V) it draws a selection box; holding Alt switches while held. In both a click
  selects, Shift+click and Shift+box add to the selection or take out, ⌘A selects every
  feature shown. ⌘Z and ⇧⌘Z undo and redo the last steps of the tool under way, then those of
  the change set.
- **Attributes read as a schema.** The inspector opens on a header card (the class's face,
  the name, what contains it, actions, status chips), then sections that fold and remember it:
  About (plain summary, the OGC definition, module, links to the standard), Findings,
  Attributes (the class's schema, required ones marked where missing), the data provider's
  attributes (stored but not declared: CityGML Generics), Structure and shape (contained
  features by class, geometries by level of detail, size) and History (provenance, versions,
  identifiers). Values sit beside their labels with units; a value made of parts reads on
  one line and opens on demand; edit, undo and info act from icons on hover and focus.
- **Every class has a face.** A class shows as its icon on a tile tinted with its CityGML
  module's colour, with a plain name (`faceOf`, ADR-0016); the same face everywhere. Module
  colours only tint faces and CityGML name chips, never the 3D view. The model tree groups
  classes by module.
- **The standard one click away.** Classes and properties offer their OGC definition, the
  class that declares them and a link to OGC 20-010; CityGML names, when shown, are chips in
  their module's colour.
- **Help where you are.** Every panel offers its own help (a ? that opens the right section),
  empty states point to the next step and its help, and the help is reachable from the
  command bar, from ? and from the bar. Help is short, searchable and in plain language.
- **Tools speak where the pointer is.** Every tool under way has a guide at the foot of the
  3D view, the same for all tools: its name and step, the next thing to do in one sentence,
  the keys that help as key caps, facts such as the drawing plane, and its problems; a close
  button and Esc end it. When the next step is a field, the guide says so, offers to go to
  the fields, and the inspector outlines them; a tool never waits in the inspector without
  the 3D view saying so. A step with no field to fill is a button in the guide ("Add a
  window"), and a consequence of the step is said there, not asked: adding a part to a
  building says that its LoD 2 envelope and terrain intersection curve move to the first
  part, and the footprint is drawn at once. The same place says briefly how a tool ended
  ("added to the change set", "ended without a change"). Measures (lengths, area) and snaps
  show on the drawing itself; the inspector holds only what is being made. Enter adds what
  the tool made, wherever the focus is, except in a field or on a button.
- **A click never ends a tool.** While a tool is under way, a click in the 3D view goes to the
  tool: a corner, a point, a wall. A click the step has no use for changes nothing, not the
  selection either; the guide says what the tool waits for and that Esc ends it. Dragging
  still turns and moves the view. To select something else, end the tool first. Precision never needs
  pixel hunting: Shift for right angles, a typed length for the next edge, typed coordinates
  (X, a space, Y) for the next corner, a rectangle from a side (X), guides at a typed distance
  (P), a top view (T). An outline and a cut take the same keys.
  When drawing on the ground, show nearby snap targets as small round dots and thin dashed
  edges projected onto the drawing plane. Smooth their edges and space the dashes in screen
  pixels so they read clearly in perspective. Overlapping edges in the same direction share
  the dash pattern. The first corner or guide fixes the drawing plane. Show its elevation
  separately from the proposed base. Guides follow visible terrain with flat spans in gaps.
  Pick the visible guide in screen space, show its point on the drawing plane, and connect
  the two marks where perspective separates them. Place the corner exactly where it previews.
  When adding a building part, highlight the candidate base edge with its owner and
  elevation in a compact caption above the tool guide. The first snap fixes the drawing plane
  and a second snap on that side sets the shared segment. Ask which part only where edges at
  different heights overlap in the view.
- **What can be set can be held.** Once a shape is made, its heights and its corners have
  handles in the 3D view: round ones move up and down, square ones on the level, each with
  its value beside it. A handle changes the same value as its field in the inspector, to the
  centimetre and within what keeps the shape valid; a corner that would make the outline cross
  stays where it was, and the guide says why. The shape's edges follow the drag. Shift takes
  the height of what the pointer is on, or squares a corner; Esc gives up the drag alone. A
  click, or Enter, opens the field; the arrow keys move a focused handle by 10 cm. Handles
  come from the tool's grips (`grips.ts`): a new tool describes what can be held and draws none.
- **Simple first, depth nested.** The default path of every tool needs no expanding.
  Advanced options (levels of detail, tolerances, mapping overrides, identifiers) sit in
  collapsible sections or secondary panels, never in the first view of a task.

## Clear and easy to use

Each new tool makes the editor harder to learn unless it works like the others. These rules
keep every tool understandable at first sight.

- **One task, one path.** A tool opens on its first step, says in one sentence what to do
  next, and has one primary action: **Add to change set**, or **Update in change set** when
  it replaces a change. Cancel and Esc leave it without a trace.
- **Start from what is there.** Fields open filled with what the tool read (the current
  heights, roof, wall), so the common change is one edit. Nothing asks for a value the editor
  already knows.
- **Few choices up front.** The first view of a tool shows only what the common case needs,
  about five fields at most. Each new field, option or button must show that no default
  could decide it; the rest is nested ("Simple first, depth nested").
- **Disabled says why.** A disabled tool, action or field shows the reason beside it or on
  hover, and what makes it available ("Finish the openings first").
- **Problems name the thing and the way out.** "A door no longer fits in its wall: move or
  remove it first", not "Invalid geometry". Each problem appears once, next to the field or
  on the drawing it concerns.
- **Check the selection before asking for work.** If the tool can determine eligibility from
  stored data, check it before asking for a sketch or a change set. Keep the selection visible.
  Show which feature or properties block the edit and give a next step the editor supports.
  Offer retry for a failed read and return to the selection for an unsupported edit. Check
  sketch-dependent problems alongside the sketch and verify the operation again on the server.
- **Same word, same place.** An action, a field or a concept has one label across tools,
  panels, help and messages, as the glossary names it, and the same action sits in the same
  place in every tool.
- **See it before it counts.** Every change is previewed in the 3D view as it will be stored,
  at its level of detail, with the measures that matter beside it.
- **No hidden modes.** What is active (tool, step, selection level, open change set) is
  visible on screen. A key never does something different without the screen showing why.

## Interaction rules

1. **Class first.** Creation starts by choosing what you make ("Building · LoD2"), then the
   tool guides the geometry. Never "draw a mesh, classify later". Once added, a new feature is
   a feature: selected in the view or the list like any other, its attributes edited the same
   way, and reshaped with the tool that made it until commit.
2. **Reversible until commit.** Every operation can be undone inside a draft change set, by
   ⌘Z or from its line in the change set's list. Inside a tool, ⌘Z first takes back the
   tool's own steps: a corner, a height dragged, a roof chosen. The [operation journal](../architecture/data-reliability.md#operation-journal-and-undo)
   records the undo.
   Committing is the only irreversible act and is always explicit.
3. **Provenance one click away.** Every value in the inspector can reveal its source,
   operation and author.
4. **Problems are shown where they are.** Findings appear on the feature in the viewport, in
   the tree and in the inspector, not only in a list. The viewport's legend of finding tints
   counts them and leads to that list.
5. **Keep the next step visible.** Use inline panels for routine work. If an edit needs a
   change set, open a dialog to start or resume one, then continue the edit. The prompt
   must be visible even when the inspector is folded. Reserve other dialogs for decisions
   that block the task, such as confirming an irreversible action.
6. **Keyboard first, mouse friendly.** Every action has a command; frequent ones have shortcuts
   shown in the UI.
7. **Bulk is normal.** Any property edit works on a selection; any selection can come from a
   query (a search, a count of what is missing, a box in the view).

## Language

- UI labels in plain language, with the CityGML name visible on hover or in a secondary line:
  "Roof type · `bldg:roofType`".
- Numbers always show units and meaningful precision (0.01 m, not 0.0100000001).
- Messages say what happened, where, and what to do next. No blame, no jargon without help.
- The UI is in English only.
- Put the next step, blockers and material consequences in the workflow. State each once
  where it matters. Use the secondary text style for brief hints and empty states. Put
  examples and detailed explanations behind the section’s help or a labelled disclosure.
  The viewport guide owns drawing instructions.

## States (design all of them)

- **Loading and work in progress.** Report user-visible reads, edits and geometry preparation
  in the shared activity monitor at the upper right of the 3D view. Name the task in plain
  language and use a percentage only when real progress is available. The monitor groups
  concurrent work and briefly delays its display to avoid flashing for quick operations.
  Frequent housekeeping, such as updating the pointer coordinates, stays quiet.
- **Keep context during a wait.** Leave usable content in place during a refresh. Keep a
  finished outline on the ground until the preview can be drawn. Keep existing features
  visible until their replacement geometry is available. Use a skeleton for a panel that
  is opening without content.
- **Settled states.** End the activity on success, failure, cancellation or replacement by
  a newer request. Show failures near the affected content, with a way to retry when
  available. Say which data is missing when a result is partial, and teach the next step
  when it is empty.

## Visual language

- Calm, cartographic interface palette; selection, severity (error / warning / info) and
  state (draft / committed) have distinct colours. The 3D view has its own restrained palette.
- Severity is never colour-only: icon + text as well.
- One type family, a tight type scale (14 px body in panels, 12 px secondary). Space is
  airy: panels padded 16–20 px, controls and rows at least 32 px high, sections apart by
  24 px. Raised surfaces (tool bar, menus, tooltips) use `--shadow-raised`.
- Motion only to explain change (selection, panel open), under 200 ms, respecting
  `prefers-reduced-motion`.
- All values come from design tokens (`apps/web/src/styles/tokens.css`). Light and dark themes.
  A new colour pair joins `tokens.test.ts`, which holds every pair to WCAG AA contrast.
- The mark is a groma seen from above, the Roman surveyor's instrument for laying out cities
  (`apps/web/src/Brand.tsx`, `public/favicon.svg`): the accent tile, never recoloured or
  redrawn. The wordmark pairs EPSq with "CityGML editor" and _Effigies parvae simulacraque_.
  Use the system font, with Inter when installed.

## The 3D view

- **Readable form.** Soft daylight from a fixed direction, gentle ambient light, crisp edges
  between surfaces and an oblique opening view that shows roofs and walls. A ground reference
  (plane or terrain context) so nothing floats. Diffuse light from below keeps shaded walls
  readable even over a dark ground. The 50 m grid uses a tone that stays discreet in both themes.
- **View appearance.** Shaded is the default. Warm, low daylight brings out height changes
  and casts shadows on editable features, drafts and the ground. Shadow edges soften with
  distance from the object casting them. Ambient occlusion makes contact with the ground
  clearer and uses a smaller depth buffer when supported. The same buffer softens the light
  along visible convex edges and fades the effect as the model gets smaller on screen.
  The model's shape and snapping stay precise.
  Fast uses simpler lighting. The two modes and the independent ground grid and surface
  edge controls are on the tool bar (D) and in the command bar. The editor remembers these
  preferences.
- **A distinctive, readable palette.** Cool atmosphere and ground, warm surfaces and muted
  terracotta roofs adapt to light and dark themes. Hover gives a lighter tint than selection.
  Selection, drafts and findings use the same tokens as the panels. Roof and wall tones
  follow face orientation, not class, so no CityGML class is named in the view.
- **Navigation that cannot get lost.** Orbit, pan and zoom with mouse, trackpad and keyboard;
  the controls are explained in the view; a north indicator and "frame selection / frame the loaded area"
  are always one action away; the camera never goes underground.
- **Motion explains.** Selecting from the tree or a finding flies to the feature (under
  600 ms, eased; instant with `prefers-reduced-motion`). Clicking a completeness count
  selects and frames the matching features, even when they are outside the current area.
- **Fast and calm.** Render on demand; load by area; never block the panels while loading.
  Refresh the local shadow map when geometry changes or the camera moves outside its coverage.
  While an area loads, the activity monitor names the task and a dashed square on the
  ground marks the area when its position is known. Zooming out widens it (up to 1.5 km).
  A quiet **Keyboard focus** label in the corner marks the focused view when navigating by
  keyboard. With the view focused, arrow keys move it.

## For people new to CityGML

- Show what things are, not how the standard names them: "Building · Roof type: gable", with
  `bldg:Building` and `bldg:roofType` as secondary text or on hover.
- Explain the few EPSq concepts (change set, source, finding, version) where they first
  appear, in one sentence, and in an always-available help.
- The first run teaches the next step: what the model contains, how to look around, how to
  make a first change.
- Codes are shown with their meaning; a raw code alone is a last resort and says why.

## Accessibility

WCAG 2.2 AA: contrast, focus visible, full keyboard operation of panels and forms, labels on
every control, viewport actions also available from the tree and inspector.

## Less is more — checklist before adding UI

- Can an existing control do this with a better default?
- Can this be a command instead of a button?
- Will a new user understand it without docs? If not, what label or empty state fixes that?
- Does it look and behave like the rest: same icon set, tool bar place, shortcut shown,
  help one click away, advanced parts nested?
- Can a newcomer finish the task from the tool's first view, without opening the help?
- Does every disabled control, empty state and problem say what to do next?
- Has it been tried in the running editor with the keyboard only, in light and dark at
  800 × 600 and 1440 × 900, and with a slow and a failing response?
