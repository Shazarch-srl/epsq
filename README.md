# EPSq

**A CityGML 3.0 editor for keeping city models up to date in 3DCityDB v5.**

EPSq gives people a place to create, explore and maintain CityGML city models together.
Work directly with the model in 3D, bring in the sources that inform it, and check its
geometry and meaning as it evolves. Every change can be reviewed and traced to the people,
reasons and evidence behind it, so the model remains useful and trustworthy over time.

_EPSq stands for Effigies Parvae Simulacraque, “small likenesses and images”._

**[Try it on Berlin Mitte](#try-it-with-a-real-city-model)** · [See the editor](#see-the-editor-in-action) · [Check format support](#citygml-and-interoperability)

<table>
  <tr>
    <td width="33%" align="center" valign="top"><img width="160" src="docs/images/model.svg" alt="" /><br /><strong>Model in context</strong><br />Draw from surveys, terrain and maps.</td>
    <td width="33%" align="center" valign="top"><img width="160" src="docs/images/review.svg" alt="" /><br /><strong>Review each change</strong><br />Check the proposal before committing.</td>
    <td width="33%" align="center" valign="top"><img width="160" src="docs/images/history.svg" alt="" /><br /><strong>Keep the history</strong><br />Trace each revision to its sources.</td>
  </tr>
</table>

EPSq is in pre-release. The Berlin case exercises the workflow from an existing model
through a reviewed edit to export and readback. [Roadmap](docs/product/roadmap.md)

## What you can do

- **Find and edit the features you need.** Combine class, area, name, identifier and
  attribute filters. Inspect building parts and surfaces in 3D, edit attributes in
  forms driven by the database schema and code lists, or update a selection in bulk.
  Shaded view adds soft daylight and contact shadows where surfaces meet.
- **Draw to survey measurements.** See nearby corners, facades and vector edges projected
  onto the drawing plane, and snap to them. Set guides at measured offsets and follow them
  over visible terrain. Type exact lengths and preview flat, shed, gable and hip roofs.
  Add a part to a building, bridge or tunnel by snapping its first side to an existing base
  edge. Split or merge
  adjoining features, or correct a roof while retaining the identifier of the building or part.
  The inspector checks whether a building
  can take another part before you draw and shows any geometry that blocks the edit; a
  surface the data classifies wrongly, such as a ground stored as a wall, can take its right class,
  and so can a construction, such as a bridge stored as a building. The
  LoD 2 terrain intersection curve of a single-volume building follows its envelope to the first part.
- **Remove a feature from the current model.** Propose the removal of a top-level
  feature and its parts from the Inspector. Commit keeps their history and refuses
  the removal while features in the resulting model still refer to them.
- **Bring your references into the view.** Overlay terrain, map imagery and vector data,
  align a photo to a facade, and compare heights. When you use terrain to set ground
  height, EPSq records the terrain file as a source of the edit. Added terrain and map
  layers stay in the project, and the browser remembers which ones you show.
- **Check the model as you work.** Locate geometry findings in 3D and distinguish existing
  defects from those an edit introduces. A project profile can flag missing attributes
  and check values against local code lists.
- **Review and trace changes.** Compare the old and proposed shapes in 3D. For changed
  attributes, see the original, proposed and current values if another edit landed in
  the meantime. Record a reason and sources before committing, then revisit earlier
  versions and see who proposed and committed each change. A person reviews and commits
  every change, including imports and proposals from AI clients.

## See the editor in action

These workflows use an official city model of Berlin Mitte. Select any screenshot to enlarge it.

<table>
  <tr>
    <th colspan="3" align="left">Update and review an existing model</th>
  </tr>
  <tr>
    <td width="33%" valign="top"><a href="docs/images/01-find-a-building.webp"><img width="260" src="docs/images/01-find-a-building.webp" alt="The Berlin court selected in the 3D view, with search results and attributes on either side" /></a><br /><strong>Find a building</strong></td>
    <td width="33%" valign="top"><a href="docs/images/02-compare-roofs.webp"><img width="260" src="docs/images/02-compare-roofs.webp" alt="A proposed gable roof in blue with the previous shape outlined in magenta" /></a><br /><strong>Compare roofs</strong></td>
    <td width="33%" valign="top"><a href="docs/images/03-review-sources.webp"><img width="260" src="docs/images/03-review-sources.webp" alt="Review panel showing a proposed storey count, the proposer and the building register cited as its source" /></a><br /><strong>Review sources</strong></td>
  </tr>
  <tr>
    <th colspan="3" align="left">Draw and check geometry</th>
  </tr>
  <tr>
    <td valign="top"><a href="docs/images/04-read-terrain.webp"><img width="260" src="docs/images/04-read-terrain.webp" alt="A height comparison over the Berlin city model and its terrain reference" /></a><br /><strong>Compare heights</strong></td>
    <td valign="top"><a href="docs/images/05-draw-from-survey.webp"><img width="260" src="docs/images/05-draw-from-survey.webp" alt="A dashed guide draped on the Berlin DGM1 near the court, with a marked snap and the drawing-plane elevation" /></a><br /><strong>Draw to scale</strong></td>
    <td valign="top"><a href="docs/images/06-check-geometry.webp"><img width="260" src="docs/images/06-check-geometry.webp" alt="A folded surface outlined in red in the 3D view beside the geometry findings" /></a><br /><strong>Find a defect</strong></td>
  </tr>
</table>

<sub>Model and terrain from the [Berlin Mitte case](cases/berlin-mitte/README.md).</sub>

## CityGML and interoperability

| Area                     | Available today                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CityGML authoring**    | LoD 1 and LoD 2 buildings, building parts and classified ground, roof, wall and closure surfaces. Add doors and windows to a LoD 3 shell and apply a rectified facade photo as a texture. Tools also cover land use, plant cover, water bodies, road and square surfaces, trees, street furniture and generic occupied spaces. Organise features with CityObjectGroups. |
| **Existing models**      | Browse registered classes and properties in **3DCityDB v5**, including with a read-only role. EPSq stores its change ledger in a separate schema and writes committed features in 3DCityDB's own format.                                                                                                                                                                |
| **File exchange**        | Use citydb-tool to load CityGML. The exchange scripts export **CityGML 3.0 with Versioning** and **CityJSON 2.0** for the current model, then import both into fresh databases and compare. CityJSON carries fewer properties and omits version history. Provenance can also be exported as PROV-JSON.                                                                  |
| **Working references**   | GeoTIFF, ESRI ASCII Grid and XYZ terrain grids. WMS, WMTS and XYZ imagery. GeoJSON, GeoPackage and Shapefile vector layers. GeoJSON footprints can also be imported as buildings. Optional 3D Tiles provide read-only context in development.                                                                                                                           |
| **Blender and AI tools** | The Blender add-on packages meshes for import as sourced building drafts. The command bar asks a language model you choose (Anthropic, OpenAI or a compatible server such as Ollama) about the model and has it propose edits; the MCP endpoint offers the same tools to other clients, in development.                                                                 |

Support for registered classes and forms has been exercised with a test Application
Domain Extension (ADE). The [roadmap](docs/product/roadmap.md) tracks import of ADE data,
properties added through ADE hooks, road networks and Relief authoring.

Besides Berlin's CityGML 1.0, EPSq is checked on OGC's CityGML 3.0 examples, a 3DBAG tile
(CityJSON, three LoDs) and a PLATEAU mesh (a geographic CRS, opened read-only).

[Compatibility with existing models](docs/architecture/compatibility.md) · [Exchange checks and known differences](docs/architecture/data-reliability.md) · [Blender add-on](integrations/blender/README.md) · [MCP tools](docs/architecture/llm-tools.md)

## Try it with a real city model

Make a survey correction on an official LoD 2 tile of Berlin Mitte, then export the
model with its history. The survey is fictional and the guided exercise takes about
an hour. [Berlin Mitte tutorial](docs/tutorial/berlin-mitte.md)

In EPSq Desktop, which is not released yet, choose **Explore Berlin Mitte** on the start screen:
it makes the model a project on your computer, with its terrain, orthophotos and guide.
[Build it from the repository](apps/desktop/README.md#installers)

With Docker Compose, Node.js 22.18 or later and Corepack installed, run from a local checkout:

```bash
corepack enable
pnpm install
pnpm case:load
pnpm case:up
```

Open <http://localhost:4330> once the server starts. The initial load downloads the
Berlin tile and its code lists. To develop EPSq or connect it to an existing database, see
[Developing EPSq and connecting databases](docs/architecture/deployment.md).

[Product principles](docs/product/principles.md) · [Documentation](docs/README.md) · [Contributor and agent instructions](AGENTS.md)

## Who makes EPSq

<a href="https://shazarch.com"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/shazarch-dark.png" /><img height="28" src="docs/images/shazarch.png" alt="Shazarch" /></picture></a>

EPSq was conceived at [Shazarch](https://shazarch.com) and is developed by Shazarch with the
EPSq contributors. Contributions are welcome; start with the
[contributor instructions](AGENTS.md).

## Licence

Copyright 2026 Shazarch s.r.l. and the EPSq contributors. EPSq's own code and documentation
are licensed under the [Apache License 2.0](LICENSE), except for the Blender add-on in
[`integrations/blender/epsq_export`](integrations/blender/README.md), which is licensed under
GPL-3.0-or-later. Third-party data and components retain their own terms; see the
[third-party notices and inventory](THIRD_PARTY_NOTICES.md). The Shazarch name and logo are
not licensed under these terms.
