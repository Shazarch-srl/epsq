# Editor revision plan, second round (R14–R18)

R8–R13 made the editor work like an editor: start in the city, draw with dimensions and
snaps, a change set with a home, the selection as the hub. This round is about **reading**:
the editor must be understood at first sight by people who are not geomatics experts (city
planners, administrations, enthusiasts) and must teach the structure of a CityGML model while
it is used. It also widens what can be made, from two classes to the ones a city plan needs.

Reviewed 2026-12-04 on the dev stack (5,786 Berlin and Bavarian LoD 2 buildings), dark and
light, 800 × 600 and 1440 × 900, by using the editor (selecting a building, then a building
part, the make-a-feature menu) and by reading `apps/web/src`. `review.md` records what lands.

## The diagnosis in brief

The editor is correct and honest, but it reads as a list of facts, not as a model.

1. **The inspector is a flat column of text.** A feature is a title (often an identifier such
   as `DEBE01AL3yF00018`), a grey class name, then label-over-value pairs under four small
   headings of equal weight. Nothing has a shape, an icon or a colour; nothing is folded; the
   eye has no anchor. A building part needs about three screens of scrolling.
2. **The structure of the model is invisible.** A building part does not say it belongs to a
   building; a building says "Building part · DEBE3DQ…" twice and nothing about what each part
   holds. Which levels of detail a feature has is hidden in rows like "Geometry #98323 LoD 2".
   The tree lists classes without their modules; the classes have no icons.
3. **Schema and data are mixed up.** Generic attributes of the data provider
   (`Datenquelle dachhoehe`, `Gemeindeschluessel`) sit between `Function` and `Roof type`, with
   the description of the data type ("String is a basic type…") as their help. Nested values
   (a height with value, status, low and high reference) take eight lines.
4. **The official documentation is unused.** The registry carries the OGC definition of every
   class and property, yet it only shows as a tooltip on a label nobody knows is a button. The
   standard (OGC 20-010) is never linked.
5. **The visual system is thin.** Thirteen hand-drawn icons, all in one place (the tool bar);
   13 px text, 4–12 px gaps; panels feel cramped; "Edit" links on every row compete with the
   values. CityGML names, when on, are grey monospace with no hint of where they come from.
6. **Two classes can be made.** Buildings and land use areas. A city plan also needs trees,
   lawns and planted beds, water, squares and roads, benches, lamps, bins, bollards and
   other objects. Each new tool would today add a branch to `useNewBuilding`.

## Findings

| #   | What we see                                                                                                          | Where                                | Sev.   |
| --- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------ |
| I1  | No visual anchor in the inspector: no class icon, no header card, title is often an identifier.                      | `Inspector.tsx` header               | high   |
| I2  | Sections cannot fold and have no icon, count or one-line explanation of what they hold.                              | `Inspector.tsx` `Section`            | high   |
| I3  | Label-above-value for every scalar: twice the height of a two-column property sheet.                                 | `app.css` `.property`                | medium |
| I4  | Generic attributes mixed with schema attributes, explained by their data type.                                       | `Properties`                         | high   |
| I5  | Nested values (height) take one line per part instead of one summary line.                                           | `Values`                             | medium |
| I6  | "Where the value comes from" hides behind a click on the label; nothing signals it.                                  | `PropertyGroup`                      | medium |
| I7  | "Edit" and "Undo" as text links on every row.                                                                        | `PropertyGroup`                      | low    |
| I8  | Provenance is eight rows of dates; versions are a separate section; identifiers are a third place.                   | `Provenance`, `Versions`             | medium |
| M1  | A part does not show its parent; a parent shows its parts as identifiers.                                            | `FeatureDetail`, `Inspector`         | high   |
| M2  | Levels of detail held by a feature are not summarised.                                                               | "Geometry and parts"                 | high   |
| M3  | Classes have no module, icon or colour; CityGML names are grey text.                                                 | `ModelTree`, `CityGmlName`           | medium |
| M4  | The OGC definitions of classes and properties are tooltips only; the standard is never linked.                       | `help.tsx` `nameHint`                | medium |
| V1  | Icon set limited to 13 drawn icons; inspector, tree and menus use none.                                              | `icons.tsx`                          | medium |
| V2  | 13 px text and 4–12 px gaps everywhere; panels feel cramped next to the 3D view.                                     | `tokens.css`, `app.css`              | medium |
| T1  | Only buildings and land use can be made; every new tool means a branch in one hook.                                  | `new-building.tsx`                   | high   |
| T2  | The area tool is bound to one class and to LoD 1–3, although space classes keep flat areas in LoD 0.                 | `geometry/area.ts`                   | medium |
| T3  | The make-a-feature menu is a flat list without groups or icons per class.                                            | `ToolBar.tsx` `ToolSlot`             | low    |
| S1  | A building part or a surface selected in a panel does not show in the 3D view: meshes carry only top-level features. | `db/meshes.ts`, `three-viewport.ts`  | high   |
| S2  | Building parts are drawn twice: their surfaces and the stored copy of their `lod2Solid`.                             | `db/meshes.ts`                       | medium |
| S3  | The 3D view selects whole buildings only; the path to a part is one step ("Part of").                                | `three-viewport.ts`, `Inspector.tsx` | medium |

## The target design

### Rules for this round

1. **Every class has a face.** A class reads as an icon on a tile in its module's colour, a
   plain name and, on demand, its CityGML name in the same colour. The same face appears in
   the tree, the inspector, the tool menu and the change set.
2. **Show the structure, not the storage.** A feature says what it belongs to, what it is
   made of (parts by class, with counts) and how it is represented (levels of detail), before
   any attribute.
3. **The standard explains itself.** Each class, property and module offers its official
   definition and a link to its section in OGC 20-010, one click away; plain words come first.
4. **Calm by default, depth on demand.** Few things visible at first; sections fold and
   remember it; nested values read on one line; actions appear on hover and focus.
5. **One tool lifecycle, declared per class.** A tool is data (class, input, fields, presets,
   builder); adding a class is adding a declaration and a tested builder, never a branch.

### A presentation layer (ADR-0016)

ADR-0002 foresaw "a separate, translatable layer keyed by qualified class/property name" for
labels and help. It becomes a data file in `@epsq/schema`
(`presentation/citygml-3.0.json`): for each **module** (namespace alias) a plain name, an
icon, a colour slot and its section in OGC 20-010; for some **classes** a plainer label, an
icon and a one-line plain description. Nothing branches on it: a class it does not list
(an ADE, a future version) falls back to its module, then to a neutral face, and still works.
Links to the standard use the document's own anchors (`20-010.html#<Class>-section`, checked
on 2026-12-04), only for classes of a standard namespace.

### Inspector

```
┌ Inspector ──────────────────────────── ? ⊟ ┐
│ ┌──┐ Bärenzwinger                ⌖ ⧉ ⋯     │  ← header card, sticky
│ │🏠│ Building · bldg:Building               │
│ └──┘ ⚠ 1 missing · LoD 1 · LoD 2            │  ← status chips
│ Building › Building part                    │  ← breadcrumb, for parts
├─────────────────────────────────────────────┤
│ ▾ ⓘ About this class                        │  folded by default
│ ▾ ≡ Attributes                 4 · + Add    │
│   Function        31001_2020 · unknown  ✎ ⓘ │  ← two columns
│   Height          33.12 m · measured     ▸  │  ← one-line summary
│   ⚠ Roof type     missing · required         │
│ ▸ ⊞ Data provider's attributes        5     │  generic attributes, folded
│ ▾ ◫ Structure and shape                     │
│   ◫ 2 building parts                         │
│     ├ Building part … 35 roofs, 30 walls…    │
│   ▢ LoD 2 solid · LoD 2 terrain curve       │
│   ⇲ 43.0 × 60.9 × 33.1 m                    │
│ ▸ ⏱ History                 2 versions      │  provenance + versions + ids
└─────────────────────────────────────────────┘
```

- **Header card** (sticky): class tile, name or "Unnamed building" with the identifier as
  secondary text, class chip, actions as icons (frame in 3D, copy link, CityGML names);
  status chips (findings, missing, levels of detail, draft/new/earlier version).
- **Breadcrumb**: a contained feature names its parent ("Building › Building part"), a click
  goes up. The API gives the parent (`FeatureDetail.parent`).
- **Sections**: one reusable `Section` (icon, title, count, help, one-line explanation shown
  when open the first time, folded state kept per section). Order: About, Findings,
  Attributes, Data provider's attributes, Structure and shape, History.
- **Property sheet**: label and value side by side when the value is short, stacked when it is
  long; nested values summarised on one line with a disclosure; edit (pencil) and info icons
  on hover and focus; the info popover holds the official definition, the CityGML name with a
  link to the standard, and where the value comes from.
- **Generic attributes** (properties the class's schema does not declare) form their own
  folded section, explained as "name–value pairs added by whoever made the data (CityGML
  Generics)".

### Model panel

- Classes grouped by module, each with its face; counts; eye and isolate as now.
- CityGML names, when on, are chips coloured by module everywhere they appear.

### Visual system

- **Icons**: Material Design Icons (`@mdi/js`, Apache 2.0, ~7,000 icons as SVG path strings,
  tree-shaken so only used ones ship) behind the existing `Icon` component and its semantic
  names. One icon, one meaning still holds; the names map to MDI paths in one file.
- **Space and type**: panels at 16–20 px padding, 8–12 px between rows, 14 px body text in
  panels, 12 px for secondary text, a 32 px control height. New tokens: `--space-5` (20),
  `--space-8` (32), `--text-xl`, `--control-height`, `--radius-lg`, `--shadow-raised`.
- **Module colours**: eight cartographic hues (`--module-1`…`--module-8`) with a soft tint
  each, in both themes, held to AA contrast in `tokens.test.ts`.

### Tools for more classes

`@epsq/geometry` declares, per kind of tool, its target classes, its builder and its
presets; the editor's **tool catalogue** (`apps/web/src/makers.ts`) lists the tools with their
input (an **outline** or a **point**) and key, and a panel per input.

| Tool              | Classes (OGC 20-010)                                                          | Input   | Geometry                                              |
| ----------------- | ----------------------------------------------------------------------------- | ------- | ----------------------------------------------------- |
| Building (as now) | `bldg:Building`                                                               | outline | LoD 1/2 solid with boundary surfaces                  |
| Area              | `luse:LandUse`, `veg:PlantCover`, `wtr:WaterBody`, `tran:Square`, `tran:Road` | outline | one flat MultiSurface in the lowest LoD the class has |
| Tree              | `veg:SolitaryVegetationObject`                                                | point   | LoD 2 solid: trunk and crown (round or conical)       |
| City furniture    | `frn:CityFurniture` (bench, bin, bollard, lamp post, sign, kiosk…)            | point   | LoD 2 solid: box or post, sized by preset             |
| Other object      | `gen:GenericOccupiedSpace`                                                    | point   | LoD 2 solid: box or post                              |

- Spaces (`PlantCover`, `WaterBody`, `Square`, `Road`) hold a flat area in
  `core:lod0MultiSurface` (OGC 20-010 §6.4: in LoD 0 a space is represented by horizontal
  surfaces; 3DCityDB gives them LoD 0, 2 and 3); thematic surfaces (`LandUse`) in
  `core:lod1MultiSurface` and up. The tool takes
  the lowest LoD the registry gives the class, so no LoD list is hard-coded.
- Trees also record `veg:height`, `veg:trunkDiameter` and `veg:crownDiameter`, the values the
  solid was built from (OGC 20-010 §8.12.1.3).
- Point tools keep placing: after Add, the next click places another with the same values,
  until Esc.
- The make-a-feature menu groups tools by module with their faces and keys.

## Phases

| Phase | Name                      | Delivers                                                                                                                                                  | Closes        |
| ----- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| R14 ✓ | A visual system with room | MDI icons behind `Icon`; airier tokens; module colour tokens with contrast tests.                                                                         | V1, V2        |
| R15 ✓ | The model explains itself | ADR-0016 and the presentation layer; class faces; CityGML name chips by module; definitions and links to OGC 20-010; tree grouped by module.              | M3, M4        |
| R16 ✓ | An inspector you can read | Header card, breadcrumb, folding sections, property sheet, one-line nested values, info popovers, generic attributes apart, structure and shape, history. | I1–I8, M1, M2 |
| R17 ✓ | More things to make       | Tool catalogue; area tool for five classes; tree, city furniture and other-object tools; grouped tool menu.                                               | T1–T3         |
| R18   | Check and record          | Guidelines, glossary, review; light and dark, keyboard, 800 × 600 and 1440 × 900.                                                                         | —             |
| R19 ✓ | Selection across levels   | Meshes carry every level (parent per feature, one run of vertices each); click again to go in, ⌘-click to the surface, Esc up; full breadcrumb.           | S1–S3         |

## Decisions

1. **Icon library.** Adopted: `@mdi/js`. Alternatives: Lucide (stroke icons, closer to the
   current drawings, ~1,500 icons, fewer domain icons such as trees, benches, water) and
   keeping hand-drawn icons (does not scale to dozens of classes). MDI has a glyph for nearly
   every city object; its paths are data and add only what is imported to the bundle.
2. **Generic attributes.** A property the class's effective schema does not declare is shown
   as a data provider's attribute. No namespace is named in code.
3. **Module colours are presentation data.** They live in the presentation layer, not in the
   UI code, and only tint faces and name chips; colour in the 3D view keeps its meaning
   (selection, severity), so classes are still not coloured there.

## What this round leaves out

- Roads as networks (sections, intersections, traffic spaces and areas) and linear features
  (walls, fences, hedges): they need a line tool and decomposition; the area tool covers the
  surface of a road or a square meanwhile.
- Implicit geometries (one prototype tree or bench reused by reference): `create-feature`
  writes explicit geometry only (ADR-0012).
- Editing geometry of committed features.
