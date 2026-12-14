# LLM tools

One registry of tools (`apps/server/src/agent/`, ADR-0036) serves MCP clients (Anthropic and
OpenAI clients, local models) and the in-app command bar through provider adapters. Each tool
is a module under `agent/tools/` and declares its access: `read` tools may read anything,
`draft` tools write only draft change sets, and no tool commits (ADR-0007).

| Tool         | Does                                                                                                               | Writes?    |
| ------------ | ------------------------------------------------------------------------------------------------------------------ | ---------- |
| `find`       | Turn a request into a structured selection (class, attributes, area, findings, history) and return summaries       | No         |
| `propose`    | Turn an instruction into domain operations in a **draft** change set, run validation, return the diff and findings | Draft only |
| `map_import` | Map a Blender import package or GeoJSON building footprints into a draft change set                                | Draft only |
| `explain`    | Explain a feature's history, a finding, or a schema concept, citing ledger records and spec sections               | No         |

## Connecting a client

The server answers MCP at `POST /mcp` (ADR-0014) using JSON-RPC 2.0 over Streamable HTTP.
Responses are JSON and the server is stateless. Connect to the development server at
`http://localhost:4310/mcp`. EPSq Desktop's server answers only its own app, so other clients
cannot reach it yet ([roadmap](../product/roadmap.md#work-without-a-release-assignment)). Only
`find` and `explain` are available on a [read-only connection](deployment.md#connecting-to-an-existing-3dcitydb)
or when no person is named.

| Tool         | Status                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| `find`       | Done: counts per class, or features by class, text, attribute conditions and box.                                    |
|              | `measures` compares a computed quantity: `volume` (m³) of the highest-LoD solids.                                    |
|              | Text is a whole objectid or identifier, or part of a name; past 10,000, `more`.                                      |
|              | The answer gives the `query` as read, which the command bar selects with.                                            |
| `explain`    | Done: a feature's properties and history, or a class and its properties.                                             |
|              | What a feature contains is listed by objectid and class (a roof, a wall).                                            |
|              | A part's or building's `shape`: footprint corners and heights, as the tools read.                                    |
| `propose`    | Done: `set-property` / `revert-property` operations and buildings from the kernel.                                   |
|              | Each `set-property` says in `evidence` where the source states its values (ADR-0035).                                |
|              | Current features reshaped keeping their objectid, by the editor's own tools:                                         |
|              | `roofs` (ADR-0017), `splits` along a cut and `merges` (ADR-0018).                                                    |
|              | `surfaceClasses`: boundary surfaces given another class, each a new surface.                                         |
|              | Corners under 1 cm apart join only with `joinCloseCorners`, the person's yes.                                        |
|              | `groups`: a named CityObjectGroup of current features, by objectid (ADR-0019).                                       |
|              | `groupMembers`: add features to a current group or take members out (ADR-0019).                                      |
| `map_import` | [Blender import packages](imports.md#blender-import-package) are passed as base64 in `package`.                      |
|              | [GeoJSON footprints](imports.md#geojson-building-footprints) take `geojson` and `height` and become LoD 1 buildings. |

## Command bar

⌘K (Ctrl+K) in the editor finds any command by name (every command the UI offers at that
moment, with its shortcut; `apps/web/src/commands.tsx`) and works without a model. Its last
entry, "Ask EPSq", asks the [language model the person set up](deployment.md#language-model-optional)
through a provider adapter (`apps/server/src/model-providers.ts`). EPSq uses Anthropic's Messages API, OpenAI's
Responses API or the Chat Completions API of compatible servers. The command bar uses
`find`, `explain` and `propose`. The server records the model ID and the original request
with the operations. The model is also told what is selected in the editor (up to 100
objectids by name, the rest counted), so "the selection" means it; the recorded request
stays the person's words. The answer lists what the model did in plain words: what `find`
found is selected with one click through the same query (`query` in its answer), the
features its tools named are links in the reply, which reads as paragraphs, lists, bold and
code (`apps/web/src/reply-text.ts`), and a draft it prepares opens with one click for review
(`apps/web/src/ask.tsx`). Up to 8 tool rounds per instruction. An answer the provider cut off at its length limit,
or that the model declined to give, is reported as such, and its tool calls are not run. While it works,
the panel shows the seconds elapsed and a Stop button (the request is abandoned; a draft
already written stays among the change sets); before a question it offers examples, the first
being "What can you do?", which the model answers in a few lines with an example each.

## Rules

- Tools speak in **registry terms** (classes, properties, codelists) and **domain operations**,
  never SQL. The registry is the tool's schema documentation, generated, not handwritten.
- Every operation from an LLM records an `agent` of kind `llm` (provider, model id) and the
  user's instruction and name in the operation parameters (`instruction`, `requestedBy`).
- A value from an LLM comes with its evidence: where the source states it. The review shows
  it under the value, and features the source says nothing about get no value (ADR-0035).
- Geometry from an LLM is limited to parametric operations (e.g. "footprint + height + roof
  type", "a cut across this part"), whose output the kernel guarantees valid. No raw
  coordinates beyond footprints and cut lines.
- Commit is never a tool.

## Examples

- "Select residential buildings in block 12 without roof type" → `find`.
- "Set storeys above ground to 4 for the selection, source: survey 2026-11" → `propose`.
- "Create a draft from this Blender package of courtyard buildings" → `map_import`.
- "Import these cadastre footprints, heights from `hoehe`" → `map_import` with `geojson`.
- "Why is this wall flagged?" → `explain`.
- "Split DEBE3Dd5w5qbmEbx where the roof steps up, 15 m from the street" → `explain` for its
  shape, then `propose` with `splits`.
