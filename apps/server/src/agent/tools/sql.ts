/**
 * `sql` (docs/architecture/llm-tools.md, ADR-0036): one SELECT on the database for what the
 * other read tools cannot answer, run so that it can only read.
 */
import { fail, ok, type Tool, type ToolDeps, text } from "../tool.ts";

/** What one query may take and answer: a model reads its rows, so few and short. */
const LIMITS = { rows: 200, milliseconds: 10_000, characters: 500 } as const;

/** `sql`: a read-only query on the 3DCityDB tables and the ledger. Read-only. */
export function sqlTool(deps: ToolDeps): Tool {
  const { store } = deps;
  return {
    name: "sql",
    title: "Query the database",
    description:
      "One SELECT (or WITH … SELECT) in PostgreSQL with PostGIS on the 3DCityDB v5 database, " +
      "for what find, aggregate and explain cannot answer. It runs read-only, for at most " +
      `${LIMITS.milliseconds / 1000} s, and answers at most ${LIMITS.rows} rows, values past ` +
      `${LIMITS.characters} characters cut. The model is in schema citydb: feature (objectid, ` +
      "objectclass_id, envelope, creation_date, termination_date: the current version of a " +
      "feature has none), objectclass (classname, namespace_id, is_toplevel), namespace " +
      "(alias, e.g. bldg), property (feature_id, parent_id for a part, namespace_id, name, " +
      "val_string, val_int, val_double, val_uom, val_uri, val_timestamp, val_feature_id, " +
      "val_geometry_id, val_lod), geometry_data (geometry, PostGIS, database CRS). EPSq's " +
      "ledger is in schema epsq: change_set (intent, status, committed_by, committed_at), " +
      "operation (change_set_id, seq, name, params as JSON, agent_id), feature_change " +
      "(change_set_id, objectid, kind), source (kind, title, uri), agent (kind, name, " +
      "model_id), finding (rule_id, severity, objectid, message, status). Give geometry as " +
      "text (ST_AsText) or measured (ST_Area, " +
      "ST_3DArea), not raw. Read-only.",
    inputSchema: {
      type: "object",
      properties: { sql: { type: "string", description: "One SELECT statement." } },
      required: ["sql"],
      additionalProperties: false,
    },
    access: "read",
    async call(args) {
      const statement = text(args.sql);
      if (statement === "") return fail("Give one SELECT statement as sql.");
      const answer = await store.readOnlySql(statement, LIMITS);
      return answer.ok ? ok(answer.value) : fail(`PostgreSQL refused it: ${answer.error}`);
    },
  };
}
