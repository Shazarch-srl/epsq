/**
 * The ledger's invariants are enforced by the database (ADR-0004). These tests run the real
 * migrations on PostgreSQL compiled to WASM (PGlite), so they need no Docker.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { migrated } from "./test-support.ts";

const PERSON = "00000000-0000-0000-0000-000000000001";
const LLM = "00000000-0000-0000-0000-000000000002";
const SOURCE = "00000000-0000-0000-0000-0000000000a1";
const CHANGE_SET = "00000000-0000-0000-0000-0000000000c1";
const FINDING = "00000000-0000-0000-0000-0000000000f1";

let db: PGlite;

beforeAll(async () => {
  db = await migrated();
  await db.exec(`
    insert into groma.agent (id, kind, name) values ('${PERSON}', 'person', 'Ada');
    insert into groma.agent (id, kind, name, model_provider, model_id)
      values ('${LLM}', 'llm', 'Assistant', 'example', 'model-1');
    insert into groma.source (id, kind, title) values ('${SOURCE}', 'survey', 'Survey 2026-11');
  `);
});

const accepts = (sql: string) => expect(db.exec(sql)).resolves.toBeDefined();
const rejects = (sql: string, message: RegExp) => expect(db.exec(sql)).rejects.toThrow(message);

// The steps build on each other, like the life of one change set: keep them in order.
describe("ledger lifecycle", () => {
  it("requires model details for LLM agents", () =>
    rejects(`insert into groma.agent (kind, name) values ('llm', 'x')`, /llm_has_model/));

  it("keeps one agent per person name", () =>
    rejects(`insert into groma.agent (kind, name) values ('person', 'Ada')`, /agent_person_name/));

  it("requires an intent", () =>
    rejects(
      `insert into groma.change_set (intent, author_id) values ('  ', '${PERSON}')`,
      /change_set_intent_check/,
    ));

  it("lets agents build a draft with sources and operations", () =>
    accepts(`
      insert into groma.change_set (id, intent, author_id) values ('${CHANGE_SET}', 'Update heights', '${PERSON}');
      insert into groma.change_set_source values ('${CHANGE_SET}', '${SOURCE}');
      insert into groma.operation (change_set_id, seq, name, params, agent_id)
        values ('${CHANGE_SET}', 1, 'setProperty', '{}', '${LLM}');
    `));

  it("keeps operations append-only", () =>
    rejects(`update groma.operation set name = 'x'`, /append-only/));

  it("does not let a draft jump to committed", () =>
    rejects(
      `update groma.change_set set status = 'committed', committed_by = '${PERSON}', committed_at = now() where id = '${CHANGE_SET}'`,
      /cannot go from draft to committed/,
    ));

  it("validates a draft", () =>
    accepts(`update groma.change_set set status = 'validated' where id = '${CHANGE_SET}'`));

  it("refuses operations outside drafts", () =>
    rejects(
      `insert into groma.operation (change_set_id, seq, name, params, agent_id) values ('${CHANGE_SET}', 2, 'x', '{}', '${PERSON}')`,
      /is not a draft/,
    ));

  it("refuses commits by an LLM", () =>
    rejects(
      `update groma.change_set set status = 'committed', committed_by = '${LLM}', committed_at = now() where id = '${CHANGE_SET}'`,
      /only be committed by a person/,
    ));

  it("requires committer and time on commit", () =>
    rejects(
      `update groma.change_set set status = 'committed' where id = '${CHANGE_SET}'`,
      /commit_fields/,
    ));

  it("lets a person commit", () =>
    accepts(
      `update groma.change_set set status = 'committed', committed_by = '${PERSON}', committed_at = now() where id = '${CHANGE_SET}'`,
    ));

  it("freezes committed change sets", () =>
    rejects(
      `update groma.change_set set intent = 'changed' where id = '${CHANGE_SET}'`,
      /is committed and cannot change/,
    ));

  it("never deletes change sets", () => rejects(`delete from groma.change_set`, /append-only/));

  it("records feature versions consistently", async () => {
    await accepts(
      `insert into groma.feature_change values ('${CHANGE_SET}', 'BLDG_1', 'modify', 5, 6)`,
    );
    await rejects(
      `insert into groma.feature_change values ('${CHANGE_SET}', 'BLDG_2', 'create', 5, 6)`,
      /create_has_no_previous/,
    );
    await rejects(`delete from groma.feature_change`, /append-only/);
  });
});

describe("finding lifecycle", () => {
  it("opens a finding", () =>
    accepts(
      `insert into groma.finding (id, rule_id, rule_version, severity, message) values ('${FINDING}', 'geometry.non-planar-polygon', 1, 'error', 'm')`,
    ));

  it("requires a reason to waive", () =>
    rejects(
      `update groma.finding set status = 'waived', waived_by = '${PERSON}', closed_at = now() where id = '${FINDING}'`,
      /waiver_fields/,
    ));

  it("refuses waivers by an LLM", () =>
    rejects(
      `update groma.finding set status = 'waived', waiver_reason = 'ok', waived_by = '${LLM}', closed_at = now() where id = '${FINDING}'`,
      /only be waived by a person/,
    ));

  it("keeps finding content immutable", () =>
    rejects(
      `update groma.finding set message = 'other' where id = '${FINDING}'`,
      /content is immutable/,
    ));

  it("lets a person waive with a reason", () =>
    accepts(
      `update groma.finding set status = 'waived', waiver_reason = 'Historic facade, accepted', waived_by = '${PERSON}', closed_at = now() where id = '${FINDING}'`,
    ));

  it("keeps closed findings final and never deletes them", async () => {
    await rejects(
      `update groma.finding set status = 'open', closed_at = null where id = '${FINDING}'`,
      /is waived and cannot change/,
    );
    await rejects(`delete from groma.finding`, /never deleted/);
  });
});
