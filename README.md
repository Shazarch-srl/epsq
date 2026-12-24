# EPSq

**A CityGML 3.0 editor for keeping city models up to date in 3DCityDB v5.**

EPSq gives people a place to create, explore and maintain CityGML city models together.
Work directly with the model in 3D, bring in the sources that inform it, and check its
geometry and meaning as it evolves. Ask in words, too: a language model you choose finds,
checks and prepares changes, even from a photo of a facade. Every change can be reviewed and
traced to the people, reasons and evidence behind it, so the model remains useful and
trustworthy over time.

_EPSq stands for Effigies Parvae Simulacraque, “small likenesses and images”._

**[Install EPSq](#install)** · [See the editor](#see-the-editor-in-action) · [What it does](#what-you-can-do) · [Formats](#citygml-and-interoperability)

<table>
  <tr>
    <td width="25%" align="center" valign="top"><img width="150" src="docs/images/model.svg" alt="" /><br /><strong>Model in context</strong><br />Draw from surveys, terrain and maps.</td>
    <td width="25%" align="center" valign="top"><img width="150" src="docs/images/assistant.svg" alt="" /><br /><strong>Ask in words</strong><br />Find, check and prepare changes, even from a photo.</td>
    <td width="25%" align="center" valign="top"><img width="150" src="docs/images/review.svg" alt="" /><br /><strong>Review each change</strong><br />Check the proposal before committing.</td>
    <td width="25%" align="center" valign="top"><img width="150" src="docs/images/history.svg" alt="" /><br /><strong>Keep the history</strong><br />Trace each revision to its sources.</td>
  </tr>
</table>

EPSq is a desktop application, free and open source. Version 0.2 is its second public release:
try it on the example or on a copy of your model, and keep backups.
[What comes next](docs/product/roadmap.md)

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
    <td valign="top"><a href="docs/images/06-check-geometry.webp"><img width="260" src="docs/images/06-check-geometry.webp" alt="The open edges of a solid outlined in red in the 3D view beside the geometry finding" /></a><br /><strong>Find a defect</strong></td>
  </tr>
  <tr>
    <th colspan="3" align="left">Ask in words</th>
  </tr>
  <tr>
    <td valign="top"><a href="docs/images/07-ask-the-assistant.webp"><img width="260" src="docs/images/07-ask-the-assistant.webp" alt="The Assistant answering a request to select the buildings whose geometry has problems, with the 102 it found selected in blue in the 3D view" /></a><br /><strong>Ask the Assistant</strong></td>
    <td></td>
    <td></td>
  </tr>
</table>

<sub>Model and terrain from the [Berlin Mitte case](cases/berlin-mitte/README.md).</sub>

## Install

1. **Download EPSq** for macOS (Apple silicon) from the
   [latest release](https://github.com/Shazarch-srl/epsq/releases/latest), open the `.dmg` and drag
   EPSq to Applications.
2. **Open it and choose Explore Berlin Mitte.** The first time, EPSq looks for PostgreSQL with
   PostGIS, where projects are kept, and guides you if it is missing: the free
   [Postgres.app](https://postgresapp.com/downloads.html) has both. No terminal, no Docker.
3. **Follow the guide** in **Help**: in about an hour you bring an official city model up to date
   from a survey. The model is real; the survey is made up.

Then make a **New local project**, or **Connect to a 3DCityDB** v5 you already have: EPSq checks it
before opening it and never changes the model before you commit. A database shared with others needs EPSq's
ledger, [which its administrator adds once](docs/architecture/deployment.md#connecting-to-an-existing-3dcitydb).

**Update** by installing a newer version over the old one: projects and settings stay. EPSq does not
update itself; on GitHub, choose **Watch › Custom › Releases** to hear of new versions.

**Windows** has no installer yet: the build exists but has not been tested there. On Linux,
and on Windows with WSL, you can [run EPSq from its source](#develop).

## What you can do

- **Find and edit features.** Search by name, class, area and attributes. Edit in forms that come
  from the database's own schema and code lists, one feature or many at once.
- **Work with AI, on your terms.** Ask a language model you choose, a local one included, in
  plain words: "Which features lack what the profile requires?", "Select the buildings whose
  geometry has problems", "Give the selected building a gable roof, eaves at 9 m". Attach a photo
  of a facade and it puts in the doors and windows it shows, measured through the wall's corners
  whatever the angle of the photo, which stays on the wall as the draft's source, or lays the
  photo there as a texture. Requests to start from show what it can do. Each value it proposes
  says where its source states it, in the review and later in the history, and only a person
  commits.
- **Draw precisely.** Snap to corners, facades and vector layers, set guides at measured offsets,
  type exact lengths and coordinates. Drag heights and corners in the 3D view, each with its value
  beside it, and undo step by step. Draw buildings with flat, shed, gable and hip roofs, add parts, correct a
  roof, split and merge, place doors and windows. Each feature keeps its identity through the edit.
- **Import what you are given.** Drop a CityGML 3.0 file, building footprints or a Blender package on
  the 3D view. See what it holds, what the model already has and what would not be kept, then
  review it as a draft.
- **Use your references.** Lay terrain, orthophotos and vector data under the model and photos on
  its facades. What an edit relies on is recorded as its source.
- **Check as you work.** See geometry defects in 3D, those already in the data apart from those an
  edit introduces, and missing attributes or values outside your code lists.
- **Review, commit, trace.** Every change goes through a draft with a reason and a source. Compare
  old and new, commit, and later see who changed what and why. Nothing is overwritten.

## CityGML and interoperability

| Area                     | Available today                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CityGML authoring**    | LoD 1 and LoD 2 buildings, building parts and classified ground, roof, wall and closure surfaces. Add doors and windows to a LoD 3 shell and apply a rectified facade photo as a texture. Tools also cover land use, plant cover, water bodies, road and square surfaces, trees, street furniture and generic occupied spaces. Organise features with CityObjectGroups.                                                                   |
| **Existing models**      | Browse registered classes and properties in **3DCityDB v5**, including with a read-only role. EPSq stores its change ledger in a separate schema and writes committed features in 3DCityDB's own format.                                                                                                                                                                                                                                  |
| **File exchange**        | Import **CityGML 3.0** files in the editor as sourced drafts; what EPSq does not keep of a file is listed. Load whole models and earlier versions with citydb-tool. The exchange scripts export **CityGML 3.0 with Versioning** and **CityJSON 2.0** for the current model, then import both into fresh databases and compare. CityJSON carries fewer properties and omits version history. Provenance can also be exported as PROV-JSON. |
| **Working references**   | GeoTIFF, ESRI ASCII Grid and XYZ terrain grids. WMS, WMTS and XYZ imagery. GeoJSON, GeoPackage and Shapefile vector layers. GeoJSON footprints can also be imported as buildings.                                                                                                                                                                                                                                                         |
| **Blender and AI tools** | The Blender add-on packages meshes for import as sourced building drafts. The Assistant panel talks with a language model you choose (Anthropic, OpenAI or a compatible server such as Ollama): it finds, counts, checks, selects and exports features and prepares drafts for you to review, including the doors and windows of a facade photo you attach; the MCP endpoint offers the same tools to other clients, in development.      |

Support for registered classes and forms has been exercised with a test Application
Domain Extension (ADE). The [roadmap](docs/product/roadmap.md) tracks import of ADE data,
properties added through ADE hooks, road networks and Relief authoring.

Besides Berlin's CityGML 1.0, EPSq is checked on OGC's CityGML 3.0 examples, a 3DBAG tile
(CityJSON, three LoDs) and a PLATEAU mesh (a geographic CRS, opened read-only).

[Compatibility with existing models](docs/architecture/compatibility.md) · [Exchange checks and known differences](docs/architecture/data-reliability.md) · [Blender add-on](integrations/blender/README.md) · [MCP tools](docs/architecture/llm-tools.md)

## Develop

With Node.js 22.18 or later and Docker:

```bash
git clone https://github.com/Shazarch-srl/epsq.git && cd epsq
corepack enable
pnpm install
pnpm case:load
pnpm case:up
```

Then open <http://localhost:4330>: the editor, on the Berlin Mitte model, reloading as you change the
code. [Other ways to run it](docs/architecture/deployment.md) · [Contributing](CONTRIBUTING.md) ·
[Documentation](docs/README.md) · [Report a problem](https://github.com/Shazarch-srl/epsq/issues)

## Credits and acknowledgements

<a href="https://shazarch.com"><img height="47" src="docs/images/shazarch-on-white.png" alt="Shazarch" /></a>&emsp;
<a href="https://www.uniroma3.it/"><img height="47" src="docs/images/roma-tre-on-white.svg" alt="Roma Tre University" /></a>

EPSq was conceived at [Shazarch](https://shazarch.com) and is developed by Shazarch and the
[Department of Architecture at Roma Tre University](https://architettura.uniroma3.it/) with the
EPSq contributors.

[Contributions are welcome!](CONTRIBUTING.md)

It builds on [3DCityDB and citydb-tool](https://www.3dcitydb.org/), PostgreSQL, PostGIS,
[three.js](https://threejs.org/), [Electron](https://www.electronjs.org/) and the CityGML standard of
the [OGC](https://www.ogc.org/standards/citygml/). The example uses open data of
[Berlin](https://daten.berlin.de/).

## Licence

Copyright 2026 Shazarch s.r.l. and the EPSq contributors. EPSq's own code and documentation
are licensed under the [Apache License 2.0](LICENSE), except for the Blender add-on in
[`integrations/blender/epsq_export`](integrations/blender/README.md), which is licensed under
GPL-3.0-or-later. Third-party data and components retain their own terms; see the
[third-party notices and inventory](THIRD_PARTY_NOTICES.md). The Shazarch name and logo are
not licensed under these terms.
