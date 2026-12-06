# Glossary

Use these terms in code, docs and UI. Add new ones in the same change that introduces them.

| Term                          | Meaning                                                                                                                                                          |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Feature**                   | A CityGML object stored as a row in `citydb.feature`; identified across versions by `objectid`.                                                                  |
| **Feature version**           | One FEATURE row. Current if `termination_date` is null.                                                                                                          |
| **Version (Versioning)**      | A CityGML 3.0 `vers:Version`: the feature versions current after a commit; exported, not stored (ADR-0015).                                                      |
| **Class**                     | A CityGML feature class from OBJECTCLASS, written qualified: `bldg:Building`.                                                                                    |
| **Module**                    | A CityGML 3.0 module (Building, Vegetation, Transportation…), known by its namespace alias (`bldg`, `veg`, `tran`); each has a colour in the editor.             |
| **Face**                      | How a class is shown: plain label, icon, module colour (presentation layer, ADR-0016).                                                                           |
| **Data provider's attribute** | A stored property the class's schema does not declare (CityGML Generics), shown apart in the inspector.                                                          |
| **Registry**                  | In-memory model of classes, types and codelists built from 3DCityDB metadata.                                                                                    |
| **Codelist**                  | A register of valid codes for a property, e.g. building functions (OGC 20-010 §6.2.1); `citydb.codelist`.                                                        |
| **Code space**                | The URI of the authority or register a code belongs to (`codeSpace`, OGC 20-010 §8.2.2.1); optional.                                                             |
| **Effective properties**      | A class's own properties plus all inherited ones.                                                                                                                |
| **Domain operation**          | A named, typed, replayable edit (e.g. `set-property`). The only way to change data.                                                                              |
| **Change set**                | A unit of intent grouping operations, with sources; draft → validated → committed or rejected.                                                                   |
| **Intent**                    | The human-readable reason for a change set; becomes `reason_for_update`.                                                                                         |
| **Agent**                     | Who performs an operation: a person, a software process, or an LLM (with model id).                                                                              |
| **Source**                    | Where data comes from: dataset, survey, import package, derived product, manual input, LLM.                                                                      |
| **Ledger**                    | The `groma` schema: agents, sources, change sets, operations, feature changes, findings.                                                                         |
| **Finding**                   | A validation result for a feature or change set; open, resolved or waived.                                                                                       |
| **Waiver**                    | An explicit acceptance of a finding, with reason and person.                                                                                                     |
| **Profile**                   | A project's file of requirements beyond the schema: required properties, code lists, blocking rules (ADR-0013).                                                  |
| **Completeness**              | How many current features have what the profile requires (`GET /completeness`); with parts, when every part has it.                                              |
| **Import package**            | Zip with `manifest.json` + `geometry.glb`, produced by the Blender add-on.                                                                                       |
| **Mesh batch**                | Triangulated surfaces of many features in one binary payload: each feature with its class and container, each vertex with its feature and class (`GET /meshes`). |
| **Commit**                    | Writing a validated change set to 3DCityDB in one transaction; only a person can do it.                                                                          |
| **Property input**            | A value as a person enters it (data type, value, qualifiers, parts), turned into PROPERTY rows by the registry.                                                  |
| **Edit**                      | The final values a change set gives one property of one feature; later operations replace earlier ones.                                                          |
| **Square up**                 | Turn a roughly rectangular 4-corner footprint into the nearest exact rectangle (`squareUp`), for gable and hip.                                                  |
| **Footprint**                 | A building's outline as a simple polygon in the CRS's horizontal plane, checked and turned counter-clockwise.                                                    |
| **Footprint import**          | GeoJSON polygons turned into LoD 1 buildings in a draft change set sourced from the file (`POST /imports/footprints`).                                           |
| **Courtyard**                 | An inner ring of a footprint: cut out of ground and roof, walled in, under a flat roof (`toFootprint`, `buildShell`).                                            |
| **Building tool**             | `buildBuilding` in `@epsq/geometry`: footprint, heights and roof type → a classified Building tree.                                                              |
| **Creation**                  | A new feature tree a change set adds (`create-feature`, ADR-0012), with every class, objectid and coordinate.                                                    |
| **Reshape**                   | Open the tool that made a creation on the inputs it was given, so adding again replaces the creation and keeps its attribute edits.                              |
| **Status bar**                | The thin bar under the editor: what the 3D view shows, what is selected, and the point under the pointer in the database CRS.                                    |
| **Fold** (a panel)            | Put a panel away to a narrow rail that brings it back; the editor keeps panel widths and folds between visits.                                                   |
| **Tool strip**                | The bar at the foot of the 3D view while a tool is under way: its step, the keys that help now, a typed length, its problems.                                    |
| **Guide**                     | A line drawing snaps to while a tool is under way: along a facade or drawn edge, or parallel to it at a typed distance.                                          |
| **Pointer mode**              | Navigate (a drag turns the view) or Select (a drag draws a selection box); a click selects in both, Alt switches while held.                                     |
| **Selection group**           | Several features selected together (Shift+click, a box, ⌘A, a search, Missing); the inspector sets a property on all of them.                                    |
| **Missing**                   | The Model tab's list of what the profile requires and features lack; each count selects those features.                                                          |
| **Creation slot**             | The one tool bar place for tools that make features: it shows the last used, its corner mark lists the rest.                                                     |
| **Tool catalogue**            | The tools that make features, each with its class, its input (an outline or a point) and its key (`apps/web/src/makers.ts`).                                     |
| **Point tool**                | A tool that places a feature with one click (tree, city furniture, other object) and stays on for the next until Esc.                                            |
| **Preset**                    | Typical sizes a point tool starts from (a bench, a conifer); the fields stay editable.                                                                           |
| **Undo** (a step)             | Appending the operations that bring the change set back to before a step (`compensation`); redo appends the step again.                                          |
| **Review**                    | The end of the Change set tab: what will be committed, what blocks it, and Commit; the bar's primary action leads there.                                         |
| **Onboarding case**           | A real model, a later survey and a guided assignment to learn EPSq on (`cases/`, roadmap R2); its check says which steps are done.                               |
