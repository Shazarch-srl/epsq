# @epsq/server

HTTP API (Hono). Connects with the standard `PG*` environment variables and loads the schema
registry at start-up.

Reading:

| Route                                                 | Returns                                                                                                                                                    |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                         | status, version, whether a database is attached                                                                                                            |
| `GET /registry/classes`                               | every registered feature class, with the ADE defining it if any                                                                                            |
| `GET /registry/classes/:name/properties`              | own and inherited properties; `required` where the profile asks for them                                                                                   |
| `GET /features/counts`                                | current top-level features per class, with its ADE if any                                                                                                  |
| `GET /features?class=&limit=&offset=`                 | feature summaries of one class (`limit` ≤ 200)                                                                                                             |
| `GET /features/select?class=&property=&value=`        | objectids for a bulk edit (≤ 10,000, plus the total); see below                                                                                            |
| `GET /features/:id`                                   | one feature version, terminated ones included                                                                                                              |
| `POST /features/extent` (`objectids`)                 | selected features' bounds in the database CRS and corners in EPSG:4978                                                                                     |
| `GET /meshes?bbox=&limit=`                            | binary mesh batch of features in an area (≤ 10,000)                                                                                                        |
| `GET /meshes?near=x,y,z&radius=`                      | same, for the square around an EPSG:4978 point                                                                                                             |
| `GET /meshes?version=`                                | the shape of one feature version, terminated ones included (404: none)                                                                                     |
| `GET /tiles/*`                                        | context tileset from `EPSQ_TILES_DIR`, if set                                                                                                              |
| `GET /history?objectid=`                              | every version of a feature, with its change set, proposers and changes                                                                                     |
| `GET /geometry-check?objectid=`                       | geometry defects of a current feature as stored, where, polygons read                                                                                      |
| `GET /me`                                             | the person the server works for, or `null`                                                                                                                 |
| `GET /sources`                                        | every source                                                                                                                                               |
| `GET /change-sets?status=`                            | change sets, newest first                                                                                                                                  |
| `GET /change-sets/:id`                                | a change set with its journal and findings                                                                                                                 |
| `GET /change-sets/:id/comparison`                     | its features' values when it was opened, and now if changed since (R4)                                                                                     |
| `GET /profile`                                        | the project's completeness profile (ADR-0013)                                                                                                              |
| `GET /case`                                           | the onboarding case (`EPSQ_CASE`) and its steps, or null                                                                                                   |
| `GET /completeness`                                   | per required property and class: current features, and how many lack it                                                                                    |
| `GET /completeness/code-lists`                        | per property bound to a list and class: features, and codes outside (R5)                                                                                   |
| `POST /transform` (`to`, `points`)                    | points between the database CRS and EPSG:4978, by PostGIS (≤ 20,000)                                                                                       |
| `GET /terrains`                                       | terrain reference layers not retired (ADR-0021)                                                                                                            |
| `POST /terrains/outline`                              | a grid's corners in EPSG:4978, from `srid` or the database's CRS                                                                                           |
| `POST /terrains` (form: `heights`, `layer`)           | adds a layer; heights as float32 LE, the file's name and SHA-256                                                                                           |
| `POST /terrains/:id/retire`                           | retires a layer: it leaves the view and stays in the ledger                                                                                                |
| `GET /terrains/:id/mesh?side=&near=&radius=`          | a layer meshed with at most `side` points a side (2–2000), binary; with `near` (x,y,z in EPSG:4978) and `radius` (m, up to 5000), only the cells around it |
| `POST /terrains/ground`                               | the lowest and highest terrain heights along `points` (database CRS) and the layer's source; `null` where no layer covers them                             |
| `GET /map-layers`                                     | map layers not retired, bottom first (ADR-0022)                                                                                                            |
| `POST /map-layers`                                    | links a service (`wms`, `wmts`, `xyz`) or copies a vector file's features (≤ 200,000)                                                                      |
| `PATCH /map-layers/:id`                               | display settings: `draped`, `height`, `opacity`, `position`                                                                                                |
| `POST /map-layers/:id/retire`                         | retires a layer: it leaves the view and stays in the ledger                                                                                                |
| `GET /map-layers/:id/features?near=&radius=&terrain=` | a vector layer's features around `near` (EPSG:4978) in EPSG:4978, draped on `terrain`                                                                      |
| `GET /map-layers/:id/features/:index`                 | a feature's attributes                                                                                                                                     |
| `POST /map-layers/lattice` (`srid`, `points`)         | points from EPSG:4978 to a service's CRS (≤ 2,500), to lay its images                                                                                      |
| `POST /heights` (`point`)                             | at a point (EPSG:4978): the model's, each terrain's and the nearest vector heights                                                                         |
| `GET /facade-images?surface=`                         | images laid on a surface, their points in EPSG:4978                                                                                                        |
| `POST /facade-images` (form: `image`, `facade`)       | lays an image (JPEG, PNG, WebP, ≤ 40 MB) on a surface by matched points                                                                                    |
| `GET /facade-images/:id/image`                        | the image's bytes                                                                                                                                          |
| `PUT /facade-images/:id/points`                       | matches its points again                                                                                                                                   |
| `POST /facade-images/:id/retire`                      | retires an image                                                                                                                                           |

`/features/select` keeps current top-level features of `class`; with `property` and `value`,
those whose property equals the value as text; with `property` alone, those without it as
completeness counts it: on the feature, and on its parts when it has any; with `property` and
`outside`, those with a code outside the list the profile binds to it (400 when it binds none). `GET /features/:id`
of a current version adds `missing`, what the profile still asks of it, with the parts that
lack a property on a feature with parts. `POST /completeness` with `objectids` counts a
selection, and also the parts in it that a property is asked of because their container lacks it;
each count names the features that lack the property (`objectids`).

`GET /features/:id/building-parts` reads the LoD 2 shells of a current building for the
parts tool. The `add-building-parts` operation records the observed row ID, new parts
and the contact choice. The server verifies the prepared geometry at append and commit
([ADR-0020](../../docs/adr/0020-model-building-parts-with-classified-contacts.md)).

Editing (a person must be named, ADR-0034; otherwise 401):

| Route                              | Does                                                                 |
| ---------------------------------- | -------------------------------------------------------------------- |
| `POST /sources`                    | registers a source (`kind`, `title`, optional details)               |
| `POST /change-sets`                | opens a draft with an `intent`                                       |
| `POST /change-sets/:id/sources`    | adds a source (`sourceId`)                                           |
| `POST /change-sets/:id/operations` | appends an operation (`name`, `params`)                              |
| `POST /change-sets/:id/validate`   | runs every rule; validated when nothing blocks                       |
| `POST /change-sets/:id/commit`     | writes new versions and created features (ADR-0010/12)               |
| `POST /change-sets/:id/reject`     | abandons the change set; it stays in the ledger                      |
| `POST /change-sets/:id/waive`      | accepts open `findings` (ids) with one `reason`, and validates again |

Who is the person: the one the server is started for, named by `EPSQ_PERSON` (the desktop, only
with `EPSQ_ACCESS_TOKEN`) or `EPSQ_DEV_PERSON` (development only).

Asking a language model (`docs/architecture/llm-tools.md`):

| Route                             | Does                                                                        |
| --------------------------------- | --------------------------------------------------------------------------- |
| `GET /assistant`                  | `available`, with the provider and model, or the `reason` it cannot be used |
| `POST /assistant` (`instruction`) | runs one instruction; 409 without a model, 502 when the model fails         |

The editor reaches these under `/api/` (see `docs/architecture/deployment.md`).
