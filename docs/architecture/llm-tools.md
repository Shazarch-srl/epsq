# LLM tools

Few, simple, powerful (ADR-0007). Exposed through MCP (works with Anthropic and OpenAI clients
and local models) and through the in-app command bar via provider adapters.

| Tool         | Does                                                                                                                                    | Writes?    |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `find`       | Turn a request into a structured selection (class, attributes, area, findings, history) and return summaries                            | No         |
| `propose`    | Turn an instruction into domain operations in a **draft** change set, run validation, return the diff and findings                      | Draft only |
| `map_import` | Inspect a source (import package, CSV, GeoJSON, CityJSON) and propose a mapping to registry classes/properties, then a draft change set | Draft only |
| `explain`    | Explain a feature's history, a finding, or a schema concept, citing ledger records and spec sections                                    | No         |

## Rules

- Tools speak in **registry terms** (classes, properties, codelists) and **domain operations**,
  never SQL. The registry is the tool's schema documentation, generated, not handwritten.
- Every operation from an LLM records an `agent` of kind `llm` (provider, model id) and the
  user's instruction in the operation parameters.
- Geometry from an LLM is limited to parametric operations (e.g. "footprint + height + roof
  type"), whose output the kernel guarantees valid. No raw coordinates beyond footprints.
- Commit is never a tool.

## Examples

- "Select residential buildings in block 12 without roof type" → `find`.
- "Set storeys above ground to 4 for the selection, source: survey 2026-11" → `propose`.
- "Import this Blender package as building installations on building X" → `map_import`.
- "Why is this wall flagged?" → `explain`.
