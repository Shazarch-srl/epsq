# @groma/server

HTTP API (Hono). Connects with the standard `PG*` environment variables and loads the schema
registry at start-up. Read-only in M0:

| Route                                 | Returns                                             |
| ------------------------------------- | --------------------------------------------------- |
| `GET /health`                         | status, version, whether a database is attached     |
| `GET /registry/classes`               | every registered feature class                      |
| `GET /features/counts`                | current top-level features per class                |
| `GET /features?class=&limit=&offset=` | feature summaries of one class (`limit` ≤ 200)      |
| `GET /meshes?bbox=&limit=`            | binary mesh batch of features in an area (≤ 10,000) |
| `GET /features/:id`                   | one feature: properties, references, provenance     |

The editor reaches these under `/api/` (see `docs/architecture/deployment.md`).
