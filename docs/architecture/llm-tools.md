# LLM tools

Few, simple, powerful (ADR-0007). Exposed through MCP (works with Anthropic and OpenAI clients
and local models) and through the in-app command bar via provider adapters.

| Tool         | Does                                                                                                                                    | Writes?    |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `find`       | Turn a request into a structured selection (class, attributes, area, findings, history) and return summaries                            | No         |
| `propose`    | Turn an instruction into domain operations in a **draft** change set, run validation, return the diff and findings                      | Draft only |
| `map_import` | Inspect a source (import package, CSV, GeoJSON, CityJSON) and propose a mapping to registry classes/properties, then a draft change set | Draft only |
| `explain`    | Explain a feature's history, a finding, or a schema concept, citing ledger records and spec sections                                    | No         |

## Connecting a client

The server answers MCP at `POST /mcp` (ADR-0014): JSON-RPC 2.0 over Streamable HTTP, plain
JSON answers, no sessions. In development point a client at `http://localhost:4310/mcp`; in
production at the editor's host, behind the proxy that identifies people. Without an
identified person, or on a database the server may not write (deployment.md, "Connecting
to an existing 3DCityDB"), only `find` and `explain` are offered.

| Tool         | Status                                                                             |
| ------------ | ---------------------------------------------------------------------------------- |
| `find`       | Done: counts per class, or features by class, text, attribute conditions and box.  |
|              | `measures` compares a computed quantity: `volume` (m³) of the highest-LoD solids.  |
|              | Text is a whole objectid or identifier, or part of a name; past 10,000, `more`.    |
| `explain`    | Done: a feature's properties and history, or a class and its properties.           |
|              | What a feature contains is listed by objectid and class (a roof, a wall).          |
|              | A part's or building's `shape`: footprint corners and heights, as the tools read.  |
| `propose`    | Done: `set-property` / `revert-property` operations and buildings from the kernel. |
|              | Current features reshaped keeping their objectid, by the editor's own tools:       |
|              | `roofs` (ADR-0017), `splits` along a cut and `merges` (ADR-0018).                  |
|              | `surfaceClasses`: boundary surfaces given another class, each a new surface.       |
|              | Corners under 1 cm apart join only with `joinCloseCorners`, the person's yes.      |
|              | `groups`: a named CityObjectGroup of current features, by objectid (ADR-0019).     |
|              | `groupMembers`: add features to a current group or take members out (ADR-0019).    |
| `map_import` | Done: a Blender import package (base64) becomes a draft; see blender-interop.md.   |
|              | GeoJSON footprints (`geojson`, `height`) become LoD 1 buildings; footprint-import. |

## Command bar

⌘K (Ctrl+K) in the editor finds any command by name (every command the UI offers at that
moment, with its shortcut; `apps/web/src/commands.tsx`) and works without a model. Its last
entry, "Ask EPSq", asks the model configured on the server (`EPSQ_LLM_*`, see
deployment.md) through a provider adapter: Anthropic's Messages API, OpenAI's Responses API
(which its reasoning models need for tools; nothing is stored at OpenAI), or the Chat
Completions API of compatible local servers. It uses `find`, `explain` and `propose`; the server
fills in the model id and the person's words itself, so they are recorded exactly. A draft it
prepares opens with one click for review. Up to 8 tool rounds per instruction. While it works,
the panel shows the seconds elapsed and a Stop button (the request is abandoned; a draft
already written stays among the change sets); before a question it offers examples, the first
being "What can you do?", which the model answers in a few lines with an example each.

## Rules

- Tools speak in **registry terms** (classes, properties, codelists) and **domain operations**,
  never SQL. The registry is the tool's schema documentation, generated, not handwritten.
- Every operation from an LLM records an `agent` of kind `llm` (provider, model id) and the
  user's instruction and name in the operation parameters (`instruction`, `requestedBy`).
- Geometry from an LLM is limited to parametric operations (e.g. "footprint + height + roof
  type", "a cut across this part"), whose output the kernel guarantees valid. No raw
  coordinates beyond footprints and cut lines.
- Commit is never a tool.

## Examples

- "Select residential buildings in block 12 without roof type" → `find`.
- "Set storeys above ground to 4 for the selection, source: survey 2026-11" → `propose`.
- "Import this Blender package as building installations on building X" → `map_import`.
- "Import these cadastre footprints, heights from `hoehe`" → `map_import` with `geojson`.
- "Why is this wall flagged?" → `explain`.
- "Split DEBE3Dd5w5qbmEbx where the roof steps up, 15 m from the street" → `explain` for its
  shape, then `propose` with `splits`.
