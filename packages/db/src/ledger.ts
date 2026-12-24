/**
 * Reads and writes of the `epsq` ledger (ADR-0004). State transitions are decided by
 * `@epsq/core`; these functions persist them, and the ledger's triggers refuse anything the
 * core would not allow.
 */
import type { Agent, ChangeSet, ChangeSetStatus, Operation, Source, SourceKind } from "@epsq/core";
import type { Queryable } from "./queryable.ts";

/** Find the person with this name, registering them on first use (ADR-0011). */
export async function findOrCreatePerson(db: Queryable, name: string): Promise<Agent> {
  await db.query(
    `insert into epsq.agent (kind, name) values ('person', $1)
     on conflict (name) where kind = 'person' do nothing`,
    [name],
  );
  const { rows } = await db.query<{ id: string; name: string }>(
    "select id::text, name from epsq.agent where kind = 'person' and name = $1",
    [name],
  );
  const row = rows[0];
  if (row === undefined) throw new Error(`Person ${name} was not stored`);
  return { id: row.id, kind: "person", name: row.name };
}

/** Find the agent for a language model, registering it on first use (ADR-0014). */
export async function findOrCreateModel(
  db: Queryable,
  provider: string,
  modelId: string,
): Promise<Agent> {
  await db.query(
    `insert into epsq.agent (kind, name, model_provider, model_id) values ('llm', $1, $2, $3)
     on conflict (model_provider, model_id) where kind = 'llm' do nothing`,
    [`${provider} ${modelId}`, provider, modelId],
  );
  const { rows } = await db.query<{ id: string; name: string }>(
    "select id::text, name from epsq.agent where kind = 'llm' and model_provider = $1 and model_id = $2",
    [provider, modelId],
  );
  const row = rows[0];
  if (row === undefined) throw new Error(`Model ${provider} ${modelId} was not stored`);
  return { id: row.id, kind: "llm", name: row.name, model: { provider, id: modelId } };
}

interface SourceRow {
  id: string;
  kind: SourceKind;
  title: string;
  uri: string | null;
  license: string | null;
  crs: string | null;
  captured_at: Date | string | null;
  accuracy_m: number | null;
  checksum: string | null;
}

const SOURCE_COLUMNS =
  "id::text, kind, title, uri, license, crs, captured_at, accuracy_m, checksum";

/** Store a source. */
export async function insertSource(db: Queryable, source: Omit<Source, "id">): Promise<Source> {
  const { rows } = await db.query<SourceRow>(
    `insert into epsq.source (kind, title, uri, license, crs, captured_at, accuracy_m, checksum)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning ${SOURCE_COLUMNS}`,
    [
      source.kind,
      source.title,
      source.uri ?? null,
      source.license ?? null,
      source.crs ?? null,
      source.capturedAt ?? null,
      source.accuracyMeters ?? null,
      source.checksum ?? null,
    ],
  );
  return toSource(rows[0]);
}

/** Every source, newest first. */
export async function listSources(db: Queryable): Promise<Source[]> {
  const { rows } = await db.query<SourceRow>(
    `select ${SOURCE_COLUMNS} from epsq.source order by created_at desc, title`,
  );
  return rows.map(toSource);
}

/** Store a new draft change set (with no sources or operations yet). */
export async function insertChangeSet(db: Queryable, changeSet: ChangeSet): Promise<void> {
  await db.query(
    "insert into epsq.change_set (id, intent, author_id, created_at) values ($1, $2, $3, $4)",
    [changeSet.id, changeSet.intent, changeSet.authorId, changeSet.createdAt],
  );
}

/**
 * A change set with its sources and journal. With `lock`, its row stays locked until the
 * transaction ends, so concurrent requests on the same change set run one after the other.
 */
export async function loadChangeSet(
  db: Queryable,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<ChangeSet | undefined> {
  const { rows } = await db.query<{
    id: string;
    intent: string;
    status: ChangeSetStatus;
    author_id: string;
    created_at: Date | string;
    committed_by: string | null;
    committed_at: Date | string | null;
  }>(
    `select id::text, intent, status, author_id::text, created_at, committed_by::text, committed_at
       from epsq.change_set where id = $1 ${options.lock === true ? "for update" : ""}`,
    [id],
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  // One after another: inside a transaction `db` is a client that runs one query at a time.
  const sources = await db.query<{ source_id: string }>(
    "select source_id::text from epsq.change_set_source where change_set_id = $1 order by source_id",
    [id],
  );
  const operations = await db.query<{
    seq: number;
    name: string;
    params: Record<string, unknown>;
    agent_id: string;
    created_at: Date | string;
  }>(
    `select seq, name, params, agent_id::text, created_at from epsq.operation
      where change_set_id = $1 order by seq`,
    [id],
  );
  return {
    id: row.id,
    intent: row.intent,
    authorId: row.author_id,
    status: row.status,
    sourceIds: sources.rows.map((s) => s.source_id),
    operations: operations.rows.map(
      (o): Operation => ({
        seq: o.seq,
        name: o.name,
        params: o.params,
        agentId: o.agent_id,
        at: iso(o.created_at),
      }),
    ),
    createdAt: iso(row.created_at),
    ...(row.committed_by === null ? {} : { committedBy: row.committed_by }),
    ...(row.committed_at === null ? {} : { committedAt: iso(row.committed_at) }),
  };
}

export interface ChangeSetSummary {
  readonly id: string;
  readonly intent: string;
  readonly status: ChangeSetStatus;
  readonly authorName: string;
  readonly createdAt: string;
  readonly operationCount: number;
}

/** Change sets, newest first, optionally of one status. */
export async function listChangeSets(
  db: Queryable,
  status?: ChangeSetStatus,
): Promise<ChangeSetSummary[]> {
  const { rows } = await db.query<{
    id: string;
    intent: string;
    status: ChangeSetStatus;
    author_name: string;
    created_at: Date | string;
    operation_count: number;
  }>(
    `select c.id::text, c.intent, c.status, a.name as author_name, c.created_at,
            (select count(*)::int from epsq.operation o where o.change_set_id = c.id) as operation_count
       from epsq.change_set c join epsq.agent a on a.id = c.author_id
      where $1::text is null or c.status = $1
      order by c.created_at desc limit 200`,
    [status ?? null],
  );
  return rows.map((r) => ({
    id: r.id,
    intent: r.intent,
    status: r.status,
    authorName: r.author_name,
    createdAt: iso(r.created_at),
    operationCount: r.operation_count,
  }));
}

/** Append one journal entry. The change set must be a draft (trigger). */
export async function insertOperation(
  db: Queryable,
  changeSetId: string,
  operation: Operation,
): Promise<void> {
  await db.query(
    `insert into epsq.operation (change_set_id, seq, name, params, agent_id, created_at)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      changeSetId,
      operation.seq,
      operation.name,
      JSON.stringify(operation.params),
      operation.agentId,
      operation.at,
    ],
  );
}

/** Record that a draft change set uses a source. Idempotent. */
export async function linkSource(db: Queryable, changeSetId: string, sourceId: string) {
  await db.query(
    `insert into epsq.change_set_source (change_set_id, source_id) values ($1, $2)
     on conflict do nothing`,
    [changeSetId, sourceId],
  );
}

/** Move a change set to `draft`, `validated` or `rejected` (commits go through writeCommit). */
export async function setChangeSetStatus(
  db: Queryable,
  changeSetId: string,
  status: Exclude<ChangeSetStatus, "committed">,
): Promise<void> {
  await db.query("update epsq.change_set set status = $2 where id = $1", [changeSetId, status]);
}

/** A validation result as `epsq.finding` stores it. */
export interface FindingInput {
  readonly ruleId: string;
  readonly ruleVersion: number;
  readonly severity: "error" | "warning" | "info";
  readonly objectid?: string;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface StoredFinding extends FindingInput {
  readonly id: string;
  readonly status: "open" | "resolved" | "waived";
  readonly waiverReason?: string;
  readonly detectedAt: string;
}

/**
 * Store the latest validation run of a change set. Its earlier open findings are resolved:
 * a run supersedes the previous one. Waived findings stay waived.
 */
export async function replaceFindings(
  db: Queryable,
  changeSetId: string,
  findings: readonly FindingInput[],
  now: Date,
): Promise<void> {
  await db.query(
    `update epsq.finding set status = 'resolved', closed_at = $2
      where change_set_id = $1 and status = 'open'`,
    [changeSetId, now.toISOString()],
  );
  if (findings.length === 0) return;
  await db.query(
    `insert into epsq.finding (rule_id, rule_version, severity, objectid, change_set_id, message,
            details, detected_at)
     select f.rule_id, f.rule_version, f.severity, f.objectid, $1, f.message, f.details, $3
       from jsonb_to_recordset($2::jsonb) as f(rule_id text, rule_version int, severity text,
            objectid text, message text, details jsonb)`,
    [
      changeSetId,
      JSON.stringify(
        findings.map((f) => ({
          rule_id: f.ruleId,
          rule_version: f.ruleVersion,
          severity: f.severity,
          objectid: f.objectid ?? null,
          message: f.message,
          details: f.details,
        })),
      ),
      now.toISOString(),
    ],
  );
}

/** Open and waived findings of a change set, most severe first, in the same order at every run. */
export async function listFindings(db: Queryable, changeSetId: string): Promise<StoredFinding[]> {
  const { rows } = await db.query<{
    id: string;
    rule_id: string;
    rule_version: number;
    severity: StoredFinding["severity"];
    objectid: string | null;
    message: string;
    details: Record<string, unknown>;
    status: StoredFinding["status"];
    waiver_reason: string | null;
    detected_at: Date | string;
  }>(
    `select id::text, rule_id, rule_version, severity, objectid, message, details, status,
            waiver_reason, detected_at
       from epsq.finding
      where change_set_id = $1 and status <> 'resolved'
      order by case severity when 'error' then 0 when 'warning' then 1 else 2 end, objectid, rule_id,
               message`,
    [changeSetId],
  );
  return rows.map((r) => ({
    id: r.id,
    ruleId: r.rule_id,
    ruleVersion: r.rule_version,
    severity: r.severity,
    ...(r.objectid === null ? {} : { objectid: r.objectid }),
    message: r.message,
    details: r.details,
    status: r.status,
    ...(r.waiver_reason === null ? {} : { waiverReason: r.waiver_reason }),
    detectedAt: iso(r.detected_at),
  }));
}

/** Accept open findings of a change set with one reason, recorded with each. */
export async function waiveFindings(
  db: Queryable,
  changeSetId: string,
  findingIds: readonly string[],
  waiver: { readonly reason: string; readonly personId: string; readonly now: Date },
): Promise<void> {
  await db.query(
    `update epsq.finding set status = 'waived', waiver_reason = $3, waived_by = $4, closed_at = $5
      where change_set_id = $1 and id = any($2::uuid[]) and status = 'open'`,
    [changeSetId, findingIds, waiver.reason, waiver.personId, waiver.now.toISOString()],
  );
}

function toSource(row: SourceRow | undefined): Source {
  if (row === undefined) throw new Error("Source was not stored");
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    ...(row.uri === null ? {} : { uri: row.uri }),
    ...(row.license === null ? {} : { license: row.license }),
    ...(row.crs === null ? {} : { crs: row.crs }),
    ...(row.captured_at === null ? {} : { capturedAt: iso(row.captured_at) }),
    ...(row.accuracy_m === null ? {} : { accuracyMeters: row.accuracy_m }),
    ...(row.checksum === null ? {} : { checksum: row.checksum }),
  };
}

const iso = (value: Date | string) => new Date(value).toISOString();
