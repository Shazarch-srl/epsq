# integrations/blender

Blender add-on (Python, Blender 4.2+ extension format) that exports a **Gromatica import package**
(ADR-0008, `docs/architecture/blender-interop.md`). Not started.

- Keep it small: select objects → describe source → write package. No CityGML logic here.
- Never depend on Blender internals beyond `bpy` public API; target the current LTS.
- Format with ruff; test the package writer outside Blender with plain pytest.
