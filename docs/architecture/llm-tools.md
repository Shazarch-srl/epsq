# LLM tools

One registry of tools (`apps/server/src/agent/`, ADR-0036) serves MCP clients (Anthropic and
OpenAI clients, local models) and the editor's Assistant through provider adapters. Each tool
is a module under `agent/tools/` and declares its access: `read` tools may read anything,
`draft` tools write only draft change sets, and no tool commits (ADR-0007).

| Tool         | Does                                                                                               | Access |
| ------------ | -------------------------------------------------------------------------------------------------- | ------ |
| `overview`   | The model at a glance: CRS, completeness profile, registry size, features per top-level class      | Read   |
| `schema`     | A class, a data type with its code lists, or the classes and types some words find                 | Read   |
| `find`       | A page of the current features a query finds (class, text, attributes, measures, box), and a total | Read   |
| `explain`    | One feature: its properties, shape and history, citing change sets and sources                     | Read   |
| `aggregate`  | The features a query finds, counted by class or attribute value, with sums of a numeric property   | Read   |
| `select`     | Selects in the editor what a query finds and frames it: the Assistant's only, MCP has no editor    | Read   |
| `check`      | What the completeness profile and the geometry rules find: model, named features, or a query       | Read   |
| `export`     | The features a query finds as a CSV or GeoJSON file, with the attributes asked for                 | Read   |
| `sql`        | One SELECT on the database, read-only, for what the others cannot answer                           | Read   |
| `drafts`     | The change sets still open, or one draft's steps, sources and findings                             | Read   |
| `propose`    | Domain operations in a new or open **draft** change set, validated; the draft's findings           | Draft  |
| `undo`       | An open draft taken back to how it was before a step, by appending compensating operations         | Draft  |
| `map_import` | A CityGML 3.0 file, Blender import package or GeoJSON footprints turned into a draft change set    | Draft  |

The guide a model reads first, as MCP server instructions and in the Assistant's system
prompt, is one text (`apps/server/src/agent/guide.ts`).

## Connecting a client

The server answers MCP at `POST /mcp` (ADR-0014) using JSON-RPC 2.0 over Streamable HTTP.
Responses are JSON and the server is stateless. Connect to the development server at
`http://localhost:4310/mcp`; the person it names (`EPSQ_DEV_PERSON`) is the one a model's
drafts are made for. With Claude Code, for example:

```bash
claude mcp add --transport http epsq http://localhost:4310/mcp
```

Clients configured by a file take the same address, e.g.
`{"mcpServers": {"epsq": {"type": "http", "url": "http://localhost:4310/mcp"}}}`. A server
started with `EPSQ_ACCESS_TOKEN` also wants `Authorization: Bearer <token>`. EPSq Desktop's
server answers only its own app, so other clients cannot reach it yet
([roadmap](../product/roadmap.md#work-without-a-release-assignment)). Only the read tools are
available on a [read-only connection](deployment.md#connecting-to-an-existing-3dcitydb) or
when no person is named.

Tools list their `title` and `annotations` (`readOnlyHint` for read tools), so a client can
let reads run without asking. Their answers come as `structuredContent` and as its JSON text.
The endpoint also offers:

- **Resources** (`apps/server/src/agent/resources.ts`), read through the tool that answers
  the same question: `epsq://overview`, `epsq://drafts` (where drafts can be made), and the
  templates `epsq://classes/{class}` and `epsq://features/{objectid}`.
- **Prompts** (`apps/server/src/agent/prompts.ts`), the jobs most often given a model:
  `report` (the model at a glance, its completeness and geometry findings),
  `fill-from-source` (`source`, and optionally `class` and `property`: values only where the
  source states them, each with its evidence) and `review-draft` (`changeSet`: what each step
  does and what to look at before committing).

| Tool         | Status                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| `overview`   | Done: features per top-level class (with its ADE), CRS, profile and its requirements.                                |
| `schema`     | Done: a class's properties with type, declaring class, `required` and the profile's `codeList`.                      |
|              | Also the class of its parts (ADR-0027) and the classes it can change to (ADR-0028).                                  |
|              | A data type with its code lists and up to 200 codes each; `search` by words; top-level classes.                      |
| `find`       | Done: features by class, text, attribute conditions and box; `limit` (up to 100) from `offset`.                      |
|              | `measures` compares a computed quantity: `volume` (m³) of the highest-LoD solids.                                    |
|              | Text is a whole objectid or identifier, or part of a name; past 10,000, `more`.                                      |
|              | `objectids` names up to 1,000 features, parts too: what a check found becomes a query to select or export.           |
|              | The answer gives the `query` as read, which the command bar selects with.                                            |
| `explain`    | Done: a feature's properties and history.                                                                            |
|              | Each version's change set, sources and the `evidence` of the values it set (ADR-0035).                               |
|              | What a feature contains is listed by objectid and class (a roof, a wall).                                            |
|              | A part's or building's `shape`: footprint corners and heights, as the tools read.                                    |
|              | With `walls`, each wall: the way it faces, its corners in metres seen from outside and its openings (ADR-0037).      |
|              | Also the images laid on each wall, whether `straight`, and the themes it has a texture in (ADR-0025).                |
|              | With `changeSet` too, the openings and textures as that open draft leaves them.                                      |
| `aggregate`  | Done: `find`'s query, grouped `by` class or by each value of a property or part (`con:height/con:value`).            |
|              | With `of`, a numeric property: how many have it, sum, mean, least and greatest per group; 100 largest groups.        |
| `check`      | Done: without objectids, missing required properties and codes outside their list, per class and property.           |
|              | With up to 20 objectids alone, what each lacks and what the geometry rules find in its stored geometry.              |
|              | With a query, the geometry of the first 1,000 features it finds, four at a time: those with findings, by rule.       |
| `select`     | Done: `find`'s query; the editor selects what it finds and frames it, as Select all does (`tools/select.ts`).        |
| `export`     | Done: up to 1,000 features in objectid order, each with up to 20 properties or parts (values joined by `;`).         |
|              | `csv` (RFC 4180) or `geojson` (RFC 7946), with the envelope's plan in WGS 84 as geometry.                            |
|              | The answer holds the `file`; the command bar offers it to save and tells the model only its name.                    |
|              | CityGML, with history, is exported by citydb-tool (`pnpm exchange`, ADR-0023).                                       |
| `sql`        | Done: one SELECT in a read-only transaction, 10 s at most, 200 rows, values cut past 500 characters.                 |
|              | Sent as one statement only, on a connection closed afterwards (`packages/db/src/read-only.ts`).                      |
| `drafts`     | Done: open change sets, newest first; or one draft's steps (number, operation, features named) and findings.         |
| `propose`    | Done: a catalogue of kinds, one module each (`apps/server/src/agent/proposals/`), as list arguments.                 |
|              | Without `changeSet` it opens a draft with `intent`; with it, it adds to that open draft.                             |
|              | The answer gives the `steps` it added and the objectids it `created`.                                                |
|              | Findings of one kind are one entry, with their `count` and the first 20 `objectids`; only a person accepts them.     |
|              | `set-property` / `revert-property` operations and buildings from the kernel.                                         |
|              | `areas` (land use, plant cover, water, square, road), `trees` with their sizes as attributes, and `objects`.         |
|              | `classChanges`: a construction given another construction class (ADR-0028); `removals`.                              |
|              | Each `set-property` says in `evidence` where the source states its values (ADR-0035).                                |
|              | Current features reshaped keeping their objectid, by the editor's own tools:                                         |
|              | `roofs` (ADR-0017), `splits` along a cut and `merges` (ADR-0018).                                                    |
|              | `surfaceClasses`: boundary surfaces given another class, each a new surface.                                         |
|              | Corners under 1 cm apart join only with `joinCloseCorners`, the person's yes.                                        |
|              | `groups`: a named CityObjectGroup of current features, by objectid (ADR-0019).                                       |
|              | `groupMembers`: add features to a current group or take members out (ADR-0019).                                      |
|              | `parts`: a part added to a current building, as the editor's part tool adds it (ADR-0020).                           |
|              | A later part, in the same call or request, joins those the draft already adds to it.                                 |
|              | Contacts are virtual only with `virtual`, the person's statement.                                                    |
|              | `openings`: doors and windows in a wall, in metres or by their corners in a photo of it (ADR-0037).                  |
|              | Wall points matched in the photo rectify it; five or more that disagree past 25 cm are refused.                      |
|              | They join the openings the wall or the draft has, in the editor's openings tool's own step.                          |
|              | `change` moves or resizes those by objectid, by the measures given; `remove` takes them out.                         |
|              | `photo.number` says which photo of the request it is: it stays on the wall, a source of the draft.                   |
|              | `textures`: a photo or an image on a wall laid as its texture in a theme, or a texture taken off (ADR-0025).         |
|              | A JPEG at an angle is straightened on the server and its copy laid (`apps/server/src/images.ts`).                    |
|              | Not yet: PNG and WebP photos and those Exif turns, which the person straightens in the editor.                       |
| `undo`       | Done: the steps from `from` on compensated, last first, as the editor's Undo appends them (`undoSteps` in core).     |
| `map_import` | [Blender import packages](imports.md#blender-import-package) are passed as base64 in `package`.                      |
|              | [GeoJSON footprints](imports.md#geojson-building-footprints) take `geojson` and `height` and become LoD 1 buildings. |
|              | [CityGML 3.0](imports.md#citygml-30) takes `citygml`, the file's text; `crs` only when the person confirms it.       |

## Assistant

The Assistant, a tab first beside the Inspector in the editor's right panel, which shows what
it selects (`apps/web/src/assistant.tsx`, its state in `conversation.ts`), is a conversation with the
[language model the person set up](deployment.md#language-model-optional). ⌘K (Ctrl+K)
finds any command by name and works without a model (`apps/web/src/commands.tsx`); its "Ask
EPSq" entry brings it in front with the question. The model is reached through a provider adapter
(`apps/server/src/model-providers.ts`): Anthropic's Messages API, OpenAI's Responses API or
the Chat Completions API of compatible servers. It gets the same tools as MCP clients, less
`map_import`, which reads a file, and with `select`, which acts on the editor
(`assistantTools` in `agent/registry.ts`).

- **A chat.** The person's questions sit on the right; each answer below, with the steps the
  model took listed as they come and folded into "n steps" once it has replied, then the
  reply, then what to do with it as buttons: select what a search found, save a file, review
  a draft. The question box stays at the bottom of the panel, with what the question goes
  with (the selection, the open draft), Past conversations and New conversation beside it;
  help is in the panel's heading. Before the first question the panel says what the
  assistant is for, shows four requests to start from as cards and lists the latest past
  conversations; the light bulb beside the question box lists every request to start from,
  by what it does (`apps/web/src/assistant-requests.tsx`). A request asks at once, goes into
  the box with its [blanks] for the person's values (the first selected, Tab to the next),
  or asks for a photo first. When a kind joins the catalogue, a request to start from shows
  it.

- **Conversation.** Each question goes with up to 20 earlier questions and their replies, so
  "and their heights?" follows on. The editor keeps the conversation in the browser for the
  next visit, without the files tools made (an export is made again by asking again). New
  conversation starts afresh and puts the one under way with the past conversations
  (`conversation-history.ts`), the latest 20, so none is lost by a click: Past conversations
  lists them to reopen, which puts the one under way away in its turn, or to forget.
- **Context.** The model is told what is selected (up to 100 objectids by name, the rest
  counted), so "the selection" means it, and the draft change set open in the editor, which
  `propose` and `undo` may continue with `changeSet`. The recorded request stays the
  person's words; the server fills in the model and the instruction of every draft tool.
- **Steps as they happen.** `POST /assistant` streams NDJSON (`assistant-route.ts`): a
  `{"step": …}` line for each tool the model used, then `{"reply": …}` or `{"error": …}`.
  Each step reads in plain words: what `find` found is selected with one click through the
  same query (`query` in its answer), what `select` chose is selected and framed as the step
  arrives, what a geometry `check` found something in is selected with one click when the
  model did not select it (`flagged`, a query by objectids), so the person can always
  select what an answer is about, a file `export` made is saved with one click, a draft a writing tool made opens
  for review; the features the tools named are links in the reply, which reads as
  paragraphs, lists, bold and code (`apps/web/src/reply-text.ts`, `apps/web/src/ask.tsx`).
  A fault while answering ends the stream with an error rather than leave it open.
- **Limits.** Up to 25 tool rounds per question. A tool answer past 40,000 characters is cut,
  and the model is told so and how to ask for less. An answer the provider cut off at its
  length limit, or that the model declined to give, is reported as such, and its tool calls
  are not run.
- **Photos.** Up to four photos go with a question (the Attach button, or paste or drop
  them), each sent as a JPEG of at most 2,000 px on its longest side, and the model is told
  their numbers, names and sizes in pixels. They go to the provider with that question only,
  and the question remembers their names (`photo-attachment.ts`). A photo that openings are
  read from, or that is laid as a texture, stays on its wall as a facade image, a source of
  the draft (`agent/photos.ts`, ADR-0037); the others are not kept.
- **Stop.** While it works the tab shows the seconds elapsed and the send button becomes
  Stop; the server ends the conversation at the next step, and a step already under way
  still finishes.
- **Cost.** With Anthropic, the request asks for prompt caching, so each tool round reads the
  guide, the tools and the conversation so far from the cache; OpenAI caches by itself.

## Rules

- Tools speak in **registry terms** (classes, properties, codelists) and **domain operations**.
  The registry is the tool's schema documentation, generated, not handwritten. `sql` is for
  questions the others cannot answer, and only reads (ADR-0036).
- Read tools may read anything; draft tools write only draft change sets, through domain
  operations (ADR-0036).
- Every operation from an LLM records an `agent` of kind `llm` (provider, model id) and the
  user's instruction and name in the operation parameters (`instruction`, `requestedBy`).
- A value from an LLM comes with its evidence: where the source states it. The review and the
  history show it with the value, and features the source says nothing about get no value (ADR-0035).
- Geometry from an LLM is limited to parametric operations (e.g. "footprint + height + roof
  type", "a cut across this part"), whose output the kernel guarantees valid. No raw
  coordinates beyond footprints and cut lines; points in a photo are read into rectangles on a
  wall through matched wall points (ADR-0037).
- Commit is never a tool.

## Examples

- "Select residential buildings in block 12 without roof type" → `find`.
- "How many buildings of each function, and their mean height?" → `aggregate`.
- "Which buildings lack what the profile requires?" → `check`.
- "Select the buildings whose geometry has problems" → `check` with a query, then `select`
  with the objectids it found.
- "Set storeys above ground to 4 for the selection, source: survey 2026-11" → `propose`.
- "Create a draft from this Blender package of courtyard buildings" → `map_import`.
- "Import these cadastre footprints, heights from `hoehe`" → `map_import` with `geojson`.
- "Why is this wall flagged?" → `explain`.
- "Put in the doors and windows this photo shows" (a photo attached) → `explain` with `walls`,
  then `propose` with `openings`, the wall's corners and each opening's matched in the photo.
- "Lay this photo as the texture of the wall it shows" (a photo attached) → `explain` with
  `walls`, then `propose` with `textures` and the wall's corners matched in the photo.
- "Move the ground-floor windows of this building up by 20 cm" → `explain` with `walls`, then
  `propose` with `openings` and their `change`.
- "Split DEBE3Dd5w5qbmEbx where the roof steps up, 15 m from the street" → `explain` for its
  shape, then `propose` with `splits`.

## Keeping the agent current

The agent is useful only while it can do what the editor does. A tool or kind added to the
editor is not the agent's until it is in the registry, so whoever changes one changes the
other, or says why not under Follow-ups:

- **A new editing tool** becomes a kind in the `propose` catalogue (`agent/proposals/`),
  built from the same package function the editor's tool calls, with a catalogue test; the
  Assistant's step text and the GUIDE name it. First read the tool's editor module: what the
  kind needs that still lives there (which walls take openings, the step a draft already
  has) moves to the package, and both call it. The kind writes the tool's own operation and
  generator, so the person can take its step up in the editor's tool.
- **A new reading or analysis** (a measure, a check, a report) extends the read tool whose
  question it answers (`find`'s query, `aggregate`, `check`) before it becomes a new tool.
- **A new editor action that is not a change** (selecting, framing, opening) becomes an
  Assistant-only tool like `select`, offered by `assistantTools`.
- **New classes, properties and code lists** need nothing: the tools read the registry. A
  tool that names classes in its description or examples is a bug (ADR-0002).
- **Then** the tool table and status above, the GUIDE (`agent/guide.ts`), the Assistant's
  "What can you do?" (`SYSTEM` in `agent/assistant.ts`), its requests to start from
  (`apps/web/src/assistant-requests.tsx`) and the step texts (`apps/web/src/ask.tsx`) say what changed.
