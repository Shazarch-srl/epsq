# Documentation

| Read this                                                            | When                                                  |
| -------------------------------------------------------------------- | ----------------------------------------------------- |
| [product/vision.md](product/vision.md)                               | First. What EPSq is and is not.                       |
| [tutorial/berlin-mitte.md](tutorial/berlin-mitte.md)                 | To learn EPSq by keeping a real model current.        |
| [product/principles.md](product/principles.md)                       | Before any design decision.                           |
| [product/roadmap.md](product/roadmap.md)                             | To know what comes next and when it is done.          |
| [ux/guidelines.md](ux/guidelines.md)                                 | Before any UI work.                                   |
| [ux/review.md](ux/review.md)                                         | To see which UI gaps are open.                        |
| [ux/revision-plan.md](ux/revision-plan.md)                           | Before R8–R13: the planned revision of the editor.    |
| [architecture/overview.md](architecture/overview.md)                 | Before any code.                                      |
| [architecture/data-reliability.md](architecture/data-reliability.md) | Before touching change sets, the ledger or commits.   |
| [architecture/schema-registry.md](architecture/schema-registry.md)   | Before touching classes, properties, codelists, ADEs. |
| [architecture/validation.md](architecture/validation.md)             | Before adding rules or profiles.                      |
| [architecture/llm-tools.md](architecture/llm-tools.md)               | Before touching MCP or the command bar.               |
| [architecture/blender-interop.md](architecture/blender-interop.md)   | Before touching imports or the add-on.                |
| [architecture/footprint-import.md](architecture/footprint-import.md) | Before touching the GeoJSON footprint import.         |
| [architecture/compatibility.md](architecture/compatibility.md)       | Before assuming what existing models hold.            |
| [architecture/deployment.md](architecture/deployment.md)             | Before touching Docker, compose files or env files.   |
| [glossary.md](glossary.md)                                           | Whenever naming something.                            |
| [adr/](adr/)                                                         | To understand or change a decision.                   |

## Licensing and publication

EPSq's own code and documentation are licensed under [Apache-2.0](../LICENSE), except for
the Blender add-on, which is licensed separately under
[GPL-3.0-or-later](../integrations/blender/epsq_export/LICENSE). Third-party materials retain
their own terms. See the [third-party notices and inventory](../THIRD_PARTY_NOTICES.md) for
sources, distributed notices and checks still needed before release.

## References

EPSq targets CityGML 3.0 only; older data reaches it already mapped to the 3.0 model by
citydb-tool. Key sources for CityGML semantics; cite them (document and section, or URL) in
code and ADRs.

- OGC CityGML 3.0 Conceptual Model Standard (OGC 20-010): <https://docs.ogc.org/is/20-010/20-010.html>
- OGC CityGML 3.0 GML Encoding Standard (OGC 21-006r2): <https://docs.ogc.org/is/21-006r2/21-006r2.html>
- CityGML 3.0 XML schemas: <https://schemas.opengis.net/citygml/3.0/>
- 3DCityDB v5 documentation: <https://docs.3dcitydb.org/>, in particular the metadata module
  (<https://docs.3dcitydb.org/1.2/3dcitydb/metadata-module/>) and codelist module
  (<https://docs.3dcitydb.org/1.2/3dcitydb/codelist-module/>)
- AdV CityGML profile for German LoD2 data (LoD2-DE): <https://sg.geodatenzentrum.de/web_public/gdz/dokumentation/deu/lod2-de.pdf>
- CityJSON 2.0: <https://www.cityjson.org/>
- val3dity error codes: <https://val3dity.readthedocs.io/>
- W3C PROV-O: <https://www.w3.org/TR/prov-o/>
