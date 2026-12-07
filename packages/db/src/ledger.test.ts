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
    insert into epsq.agent (id, kind, name) values ('${PERSON}', 'person', 'Ada');
    insert into epsq.agent (id, kind, name, model_provider, model_id)
      values ('${LLM}', 'llm', 'Assistant', 'example', 'model-1');
    insert into epsq.source (id, kind, title) values ('${SOURCE}', 'survey', 'Survey 2026-11');
  `);
});

const accepts = (sql: string) => expect(db.exec(sql)).resolves.toBeDefined();
const rejects = (sql: string, message: RegExp) => expect(db.exec(sql)).rejects.toThrow(message);

// The steps build on each other, like the life of one change set: keep them in order.
describe("ledger lifecycle", () => {
  it("requires model details for LLM agents", () =>
    rejects(`insert into epsq.agent (kind, name) values ('llm', 'x')`, /llm_has_model/));

  it("keeps one agent per person name", () =>
    rejects(`insert into epsq.agent (kind, name) values ('person', 'Ada')`, /agent_person_name/));

  it("requires an intent", () =>
    rejects(
      `insert into epsq.change_set (intent, author_id) values ('  ', '${PERSON}')`,
      /change_set_intent_check/,
    ));

  it("lets agents build a draft with sources and operations", () =>
    accepts(`
      insert into epsq.change_set (id, intent, author_id) values ('${CHANGE_SET}', 'Update heights', '${PERSON}');
      insert into epsq.change_set_source values ('${CHANGE_SET}', '${SOURCE}');
      insert into epsq.operation (change_set_id, seq, name, params, agent_id)
        values ('${CHANGE_SET}', 1, 'setProperty', '{}', '${LLM}');
    `));

  it("keeps operations append-only", () =>
    rejects(`update epsq.operation set name = 'x'`, /append-only/));

  it("does not let a draft jump to committed", () =>
    rejects(
      `update epsq.change_set set status = 'committed', committed_by = '${PERSON}', committed_at = now() where id = '${CHANGE_SET}'`,
      /cannot go from draft to committed/,
    ));

  it("validates a draft", () =>
    accepts(`update epsq.change_set set status = 'validated' where id = '${CHANGE_SET}'`));

  it("refuses operations outside drafts", () =>
    rejects(
      `insert into epsq.operation (change_set_id, seq, name, params, agent_id) values ('${CHANGE_SET}', 2, 'x', '{}', '${PERSON}')`,
      /is not a draft/,
    ));

  it("refuses commits by an LLM", () =>
    rejects(
      `update epsq.change_set set status = 'committed', committed_by = '${LLM}', committed_at = now() where id = '${CHANGE_SET}'`,
      /only be committed by a person/,
    ));

  it("requires committer and time on commit", () =>
    rejects(
      `update epsq.change_set set status = 'committed' where id = '${CHANGE_SET}'`,
      /commit_fields/,
    ));

  it("lets a person commit", () =>
    accepts(
      `update epsq.change_set set status = 'committed', committed_by = '${PERSON}', committed_at = now() where id = '${CHANGE_SET}'`,
    ));

  it("freezes committed change sets", () =>
    rejects(
      `update epsq.change_set set intent = 'changed' where id = '${CHANGE_SET}'`,
      /is committed and cannot change/,
    ));

  it("never deletes change sets", () => rejects(`delete from epsq.change_set`, /append-only/));

  it("records feature versions consistently", async () => {
    await accepts(
      `insert into epsq.feature_change values ('${CHANGE_SET}', 'BLDG_1', 'modify', 5, 6)`,
    );
    await rejects(
      `insert into epsq.feature_change values ('${CHANGE_SET}', 'BLDG_2', 'create', 5, 6)`,
      /create_has_no_previous/,
    );
    await rejects(`delete from epsq.feature_change`, /append-only/);
  });
});

describe("finding lifecycle", () => {
  it("opens a finding", () =>
    accepts(
      `insert into epsq.finding (id, rule_id, rule_version, severity, message) values ('${FINDING}', 'geometry.non-planar-polygon', 1, 'error', 'm')`,
    ));

  it("requires a reason to waive", () =>
    rejects(
      `update epsq.finding set status = 'waived', waived_by = '${PERSON}', closed_at = now() where id = '${FINDING}'`,
      /waiver_fields/,
    ));

  it("refuses waivers by an LLM", () =>
    rejects(
      `update epsq.finding set status = 'waived', waiver_reason = 'ok', waived_by = '${LLM}', closed_at = now() where id = '${FINDING}'`,
      /only be waived by a person/,
    ));

  it("keeps finding content immutable", () =>
    rejects(
      `update epsq.finding set message = 'other' where id = '${FINDING}'`,
      /content is immutable/,
    ));

  it("lets a person waive with a reason", () =>
    accepts(
      `update epsq.finding set status = 'waived', waiver_reason = 'Historic facade, accepted', waived_by = '${PERSON}', closed_at = now() where id = '${FINDING}'`,
    ));

  it("keeps closed findings final and never deletes them", async () => {
    await rejects(
      `update epsq.finding set status = 'open', closed_at = null where id = '${FINDING}'`,
      /is waived and cannot change/,
    );
    await rejects(`delete from epsq.finding`, /never deleted/);
  });
});

describe("terrain layers (ADR-0021)", () => {
  const TERRAIN = "00000000-0000-0000-0000-0000000000d1";
  // A 2 × 2 grid: four 32-bit heights.
  const add = (id: string, agent: string) => `
    insert into epsq.terrain (id, name, source_id, srid, west, north, cell_width, cell_height,
                              column_count, row_count, heights, min_height, max_height, added_by)
    values ('${id}', 'DGM1', '${SOURCE}', 25833, 0, 2, 1, 1, 2, 2,
            decode(repeat('0000803f', 4), 'hex'), 1, 1, '${agent}')`;

  it("is added by a person, with as many heights as cells", async () => {
    await rejects(add(TERRAIN, LLM), /added by a person/);
    await rejects(add(TERRAIN, PERSON).replace("2, 2,\n", "3, 2,\n"), /terrain_heights_fill_grid/);
    await accepts(add(TERRAIN, PERSON));
  });

  it("is retired once, never changed otherwise nor deleted", async () => {
    await rejects(`update epsq.terrain set name = 'x'`, /only be retired/);
    await rejects(`delete from epsq.terrain`, /retired, not deleted/);
    await accepts(`update epsq.terrain set retired_by = '${PERSON}', retired_at = now()`);
    await rejects(`update epsq.terrain set retired_at = now()`, /only be retired/);
  });
});
