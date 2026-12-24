# Documentation

## Try the editor

- [Install EPSq](../README.md#install) on your computer.
- [Berlin Mitte tutorial](tutorial/berlin-mitte.md) guides a survey update on an official
  city model, through review, commit, export and readback.
- [Glossary](glossary.md) defines the terms used in the editor and documentation.

## Run EPSq

- [EPSq Desktop](../apps/desktop/README.md) explains how to build, run and package the application.
- [Developing EPSq and connecting databases](architecture/deployment.md) covers the development
  stack, existing 3DCityDB databases, access roles and the language model.
- [Compatibility](architecture/compatibility.md) lists the models EPSq has been tested on,
  the edits verified and the limits observed.

## Contribute

- [Contributing](../CONTRIBUTING.md) explains how to propose a change.
- [Product principles](product/principles.md) describes the people EPSq serves and the
  principles that guide its design. The [roadmap](product/roadmap.md) tracks release work
  and how it will be verified.
- [Contributor instructions](../AGENTS.md) gives the repository map, invariants and checks.
  Start with the [architecture overview](architecture/overview.md) and consult the
  [decision records](adr/README.md) relevant to the change.
- [UX and UI guidelines](ux/guidelines.md) covers the editor's tools, interactions, states
  and accessibility. The [gallery notes](images/README.md) describe how to reproduce the
  screenshots.

## Technical reference

- [Change sets, provenance and exchange](architecture/data-reliability.md) covers the
  journal, commits, feature history and what the export checks compare.
- [Schema registry](architecture/schema-registry.md) and [validation](architecture/validation.md)
  cover classes, properties, code lists, rules and project profiles.
- [Imports](architecture/imports.md) describes the CityGML, Blender package and GeoJSON
  footprint formats. The [Blender add-on guide](../integrations/blender/README.md) covers installation
  and export.
- [HTTP API](../apps/server/README.md) and [MCP tools](architecture/llm-tools.md) describe
  the interfaces for other clients.

## Licensing

EPSq's code and documentation are licensed under [Apache-2.0](../LICENSE). The Blender
add-on has its own [GPL-3.0-or-later licence](../integrations/blender/epsq_export/LICENSE).
Third-party materials retain their own terms. See the [third-party notices and inventory](../THIRD_PARTY_NOTICES.md).

## Standards and references

EPSq works with CityGML 3.0. citydb-tool maps older data to that model on import. Cite the
relevant document and section when implementing CityGML semantics.

- [CityGML 3.0 Conceptual Model Standard (OGC 20-010)](https://docs.ogc.org/is/20-010/20-010.html)
- [CityGML 3.0 GML Encoding Standard (OGC 21-006r2)](https://docs.ogc.org/is/21-006r2/21-006r2.html)
- [CityGML 3.0 XML schemas](https://schemas.opengis.net/citygml/3.0/)
- [3DCityDB v5 documentation](https://docs.3dcitydb.org/), including the
  [metadata module](https://docs.3dcitydb.org/1.2/3dcitydb/metadata-module/) and
  [codelist module](https://docs.3dcitydb.org/1.2/3dcitydb/codelist-module/)
- [AdV CityGML profile for German LoD 2 data (LoD2-DE)](https://sg.geodatenzentrum.de/web_public/gdz/dokumentation/deu/lod2-de.pdf)
- [CityJSON 2.0](https://www.cityjson.org/)
- [val3dity](https://val3dity.readthedocs.io/), and [how EPSq's checks compare with it](../cases/val3dity/README.md)
- [W3C PROV-O](https://www.w3.org/TR/prov-o/)
