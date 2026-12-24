/**
 * The editing flow against the dev 3DCityDB, from draft to history. Everything runs inside
 * one transaction per test that is rolled back. Run with `pnpm test:db`.
 */
import { membersOperation } from "@epsq/core";
import { loadRegistry, versioningHistory } from "@epsq/db";
import { seedBuilding } from "@epsq/db/test-support";
import { NO_PROFILE, type Profile } from "@epsq/validation";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { createEditing } from "./editing.ts";
import { savepointTransact } from "./transaction.ts";

const configured = process.env.PGHOST !== undefined;
const FUNCTION_LIST =
  "http://www.sig3d.org/codelists/standard/building/2.0/_AbstractBuilding_function.xml";

describe.skipIf(!configured)("editing a feature end to end", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  let editing: ReturnType<typeof createEditing>;

  beforeAll(() => {
    pool = new pg.Pool();
  });
  afterAll(() => pool?.end());
  /** Editing over this transaction, validating under `profile`. */
  // Shared by everything a test starts, so change set ids never repeat within its transaction.
  let ids = 0;
  let minutes = 0;
  async function start(profile: Profile) {
    editing = createEditing({
      registry: await loadRegistry(tx),
      profile,
      transact: savepointTransact(tx),
      newId: () => `00000000-0000-0000-0000-${String(++ids).padStart(12, "0")}`,
      now: () => new Date(Date.UTC(2026, 11, 3, 12, minutes++)),
    });
  }
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query("begin");
    await seedBuilding(tx);
    ids = 0;
    minutes = 0;
    await start(NO_PROFILE);
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  /** The parts of API answers these tests read. */
  interface Reply {
    readonly id: string;
    readonly error: string;
    readonly changeSet: {
      readonly id: string;
      readonly status: string;
      readonly operations: unknown[];
    };
    readonly findings: {
      readonly id: string;
      readonly ruleId: string;
      readonly severity: string;
      readonly status: string;
      readonly kind: string;
      readonly waivable: boolean;
      readonly blocking: boolean;
      readonly details: Readonly<Record<string, unknown>>;
    }[];
    readonly versions: unknown[];
    readonly 0?: unknown;
  }
  const call = async (method: string, path: string, body?: unknown, user = "Ada Surveyor") => {
    // Each person has their own EPSq, all on one database (ADR-0034).
    const response = await createApp({ version: "test", editing, person: user }).request(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Reply };
  };
  const setFunction = (code: string, codeSpace = FUNCTION_LIST) => ({
    name: "set-property",
    params: {
      objectids: ["epsq-test-building"],
      property: "bldg:function",
      values: [{ type: "core:Code", value: code, qualifiers: { codeSpace } }],
    },
  });

  /** A draft with a source and one edit. */
  async function draft(code = "1000") {
    const created = await call("POST", "/change-sets", { intent: "Fix the test building" });
    const id: string = created.body.changeSet.id;
    const source = await call("POST", "/sources", { kind: "survey", title: "Site visit" });
    await call("POST", `/change-sets/${id}/sources`, { sourceId: source.body.id });
    await call("POST", `/change-sets/${id}/operations`, setFunction(code));
    return id;
  }

  it("goes from draft to committed and shows up in the feature's history", async () => {
    const id = await draft();
    const validated = await call("POST", `/change-sets/${id}/validate`);
    expect(validated.body.changeSet.status).toBe("validated");
    expect(validated.body.findings).toEqual([]);

    const committed = await call("POST", `/change-sets/${id}/commit`);
    expect(committed.status).toBe(200);
    expect(committed.body.changeSet).toMatchObject({ status: "committed" });
    expect(committed.body.versions).toHaveLength(2);

    const history = await call("GET", "/history?objectid=epsq-test-building");
    expect(history.body[0]).toMatchObject({
      reasonForUpdate: "Fix the test building",
      updatingPerson: "Ada Surveyor",
      changeSet: { id, committedBy: "Ada Surveyor", sources: [{ title: "Site visit" }] },
    });
  });

  async function removalDraft() {
    const created = await call("POST", "/change-sets", { intent: "Remove a duplicate" });
    const id = created.body.changeSet.id;
    const source = await call("POST", "/sources", { kind: "survey", title: "Site visit" });
    await call("POST", `/change-sets/${id}/sources`, { sourceId: source.body.id });
    const propose = async (objectid: string) => {
      const { rows } = await tx.query<{ id: number }>(
        "select id::int from citydb.feature where objectid = $1 and termination_date is null",
        [objectid],
      );
      return call("POST", `/change-sets/${id}/operations`, {
        name: "remove-feature",
        params: { objectid, baseVersion: rows[0]?.id },
      });
    };
    return { id, propose };
  }

  it("removes a whole top-level feature from the current model and keeps its history", async () => {
    const { id, propose } = await removalDraft();
    expect((await propose("epsq-test-roof")).status).toBe(400);
    expect((await propose("epsq-test-building")).status).toBe(200);
    expect((await call("POST", `/change-sets/${id}/validate`)).status).toBe(200);
    expect(await call("POST", `/change-sets/${id}/commit`)).toMatchObject({
      status: 200,
      body: { terminated: expect.arrayContaining(["epsq-test-building", "epsq-test-roof"]) },
    });
    const { rows } = await tx.query(
      "select id from citydb.feature where objectid like 'epsq-test-%' and termination_date is null",
    );
    expect(rows).toEqual([]);
    const history = await call("GET", "/history?objectid=epsq-test-building");
    expect(history.body).toMatchObject([
      {
        reasonForUpdate: "seeded",
        terminationDate: expect.any(String),
        endedBy: { intent: "Remove a duplicate", committedBy: "Ada Surveyor" },
      },
    ]);
    const exportHistory = await versioningHistory(tx);
    const ended = exportHistory.rows.find((row) => row.objectid === "epsq-test-building");
    expect(ended?.terminationDate).toBeDefined();
    expect(exportHistory.commits.find((commit) => commit.id === id)?.changes).toContainEqual({
      previous: ended?.id,
    });
  });

  it("refuses a commit when an active feature references a contained feature", async () => {
    const { id, propose } = await removalDraft();
    expect((await propose("epsq-test-building")).status).toBe(200);
    await call("POST", `/change-sets/${id}/validate`);
    // This reference appeared after validation. The commit must check again.
    await tx.query(`
      insert into citydb.feature (id, objectclass_id, objectid)
      values (nextval('citydb.feature_seq'), pg_temp.oc('grp', 'CityObjectGroup'), 'active-referrer'),
             (nextval('citydb.feature_seq'), pg_temp.oc('bldg', 'Building'), 'retained-member');
      insert into citydb.property (id, feature_id, namespace_id, datatype_id, name, val_feature_id, val_relation_type)
        select nextval('citydb.property_seq'), id, pg_temp.ns('grp'), pg_temp.dt('core', 'FeatureProperty'),
               'groupMember', roof, 0
          from citydb.feature cross join seed_ids where objectid = 'active-referrer';
    `);
    expect(await call("POST", `/change-sets/${id}/commit`)).toMatchObject({
      status: 409,
      body: { error: expect.stringContaining("active-referrer still refers to epsq-test-roof") },
    });
    const { rows } = await tx.query(
      "select id from citydb.feature where objectid like 'epsq-test-%' and termination_date is null",
    );
    expect(rows).toHaveLength(2);

    const operation = membersOperation("active-referrer", [{ objectid: "retained-member" }]);
    expect((await call("POST", `/change-sets/${id}/operations`, operation)).status).toBe(200);
    await call("POST", `/change-sets/${id}/validate`);
    expect((await call("POST", `/change-sets/${id}/commit`)).status).toBe(200);
  });

  it("compares a draft with the feature as it was when opened and as a later commit left it", async () => {
    const first = await draft("1000");
    const second = await draft("1010");
    const before = await call("GET", `/change-sets/${second}/comparison`);
    expect(before.body).toMatchObject({
      features: [
        {
          objectid: "epsq-test-building",
          properties: [{ property: "bldg:function", opened: [{ value: "9998" }] }],
        },
      ],
      proposedBy: [],
    });
    expect(JSON.stringify(before.body)).not.toContain('"since"');
    // Another person reviewing it is told who proposed it.
    const byOther = await call(
      "GET",
      `/change-sets/${second}/comparison`,
      undefined,
      "Bo Reviewer",
    );
    expect(byOther.body).toMatchObject({ proposedBy: [{ name: "Ada Surveyor", kind: "person" }] });

    await call("POST", `/change-sets/${first}/validate`);
    await call("POST", `/change-sets/${first}/commit`);
    const after = await call("GET", `/change-sets/${second}/comparison`);
    expect(after.body).toMatchObject({
      features: [
        {
          objectid: "epsq-test-building",
          since: { changeSet: { id: first, intent: "Fix the test building" } },
          properties: [
            { property: "bldg:function", opened: [{ value: "9998" }], now: [{ value: "1000" }] },
          ],
        },
      ],
    });
    // The committed one is history: no later commit to tell, not even its own.
    const committed = await call("GET", `/change-sets/${first}/comparison`);
    expect(JSON.stringify(committed.body)).not.toContain('"since"');
    expect((await call("GET", "/change-sets/not-a-uuid/comparison")).status).toBe(404);
  });

  it("tells in the history what each version changed and who proposed it", async () => {
    const created = await call("POST", "/change-sets", { intent: "Function from the survey" });
    const id = created.body.changeSet.id;
    const source = await call("POST", "/sources", { kind: "survey", title: "Site visit" });
    await call("POST", `/change-sets/${id}/sources`, { sourceId: source.body.id });
    const model = { person: "Ada Surveyor", provider: "test", model: "m-1", instruction: "Set it" };
    await editing.appendAll(model, id, [setFunction("1000")]);
    await call("POST", `/change-sets/${id}/validate`);
    expect((await call("POST", `/change-sets/${id}/commit`)).status).toBe(200);

    const history = await call("GET", "/history?objectid=epsq-test-building");
    expect(history.body).toMatchObject([
      {
        changeSet: {
          proposedBy: [
            { name: "test m-1", kind: "llm", requestedBy: "Ada Surveyor", instruction: "Set it" },
          ],
        },
        changes: [
          {
            property: "bldg:function",
            before: [{ value: "9998" }],
            after: [{ value: "1000" }],
          },
        ],
      },
      { id: expect.any(Number) },
    ]);
    expect(JSON.stringify((history.body as unknown as unknown[])[1])).not.toContain("changes");
  });

  it("reports what the profile requires, blocking only when the profile says so", async () => {
    const roofType: Profile = {
      ...NO_PROFILE,
      id: "test",
      version: 1,
      title: "Test",
      required: [{ class: "bldg:Building", properties: ["bldg:roofType", "bldg:function"] }],
    };
    await start(roofType);
    const lenient = await call("POST", `/change-sets/${await draft()}/validate`);
    expect(lenient.body.changeSet.status).toBe("validated");
    expect(lenient.body.findings).toMatchObject([
      {
        ruleId: "completeness.required-property",
        severity: "warning",
        blocking: false,
        details: { property: "bldg:roofType", profile: "test@1" },
      },
    ]);

    await start({ ...roofType, blocking: ["completeness.required-property"] });
    const strict = await call("POST", `/change-sets/${await draft()}/validate`);
    expect(strict.body.changeSet.status).toBe("draft");
    // The first draft is still open and edits the same building: both people are told.
    expect(strict.body.findings).toMatchObject([
      { ruleId: "completeness.required-property", blocking: true },
      { ruleId: "concurrency.overlapping-draft", blocking: false, objectid: "epsq-test-building" },
    ]);
  });

  it("tells a geometry defect the data already had from one the change makes", async () => {
    // The stored roof is warped: one corner 2 m off the plane of the others.
    const warped = [
      [0, 0, 10],
      [10, 0, 10],
      [10, 10, 12],
      [0, 10, 10],
      [0, 0, 10],
    ];
    await tx.query(
      `update citydb.geometry_data
          set geometry = st_geomfromtext($1, (select srid from citydb.database_srs))
        where feature_id = (select id from citydb.feature where objectid = 'epsq-test-roof')`,
      [`POLYGON Z ((${warped.map((p) => p.join(" ")).join(", ")}))`],
    );
    const reshape = (exterior: number[][]) => ({
      name: "reshape-feature",
      params: {
        feature: {
          objectid: "epsq-test-building",
          className: "bldg:Building",
          geometries: [],
          children: [
            {
              property: "core:boundary",
              feature: {
                objectid: "epsq-test-roof",
                className: "con:RoofSurface",
                geometries: [
                  {
                    property: "core:lod2MultiSurface",
                    lod: "2",
                    geometry: {
                      type: "MultiSurface",
                      objectid: "kept-roof",
                      polygons: [{ objectid: "kept-roof-1", exterior }],
                    },
                  },
                ],
                children: [],
              },
            },
          ],
        },
      },
    });
    const id = await draft();
    const roofFindings = async () =>
      (await call("POST", `/change-sets/${id}/validate`)).body.findings
        .filter((f) => f.ruleId === "geometry.non-planar-polygon")
        .map((f) => [f.severity, f.blocking, f.details.alreadyThere]);

    // Kept as it was: a note that it was already there, which does not block.
    await call("POST", `/change-sets/${id}/operations`, reshape(warped));
    expect(await roofFindings()).toEqual([["info", false, true]]);
    // Warped further by the change: an error that blocks.
    const worse = warped.map(([x = 0, y = 0, z = 0]) => [x, y, x === 10 && y === 10 ? 13 : z]);
    await call("POST", `/change-sets/${id}/operations`, reshape(worse));
    expect(await roofFindings()).toEqual([["error", true, undefined]]);
  });

  it("keeps a change set with blocking findings in draft, and refuses to commit it", async () => {
    const id = await draft("4242");
    const validated = await call("POST", `/change-sets/${id}/validate`);
    expect(validated.body.changeSet.status).toBe("draft");
    expect(validated.body.findings).toMatchObject([
      { ruleId: "semantic.codelist-value", objectid: "epsq-test-building", status: "open" },
    ]);
    const refused = await call("POST", `/change-sets/${id}/commit`);
    expect(refused).toMatchObject({
      status: 409,
      body: { error: "Validate the change set before committing it." },
    });
  });

  const waive = (id: string, findings: readonly (string | undefined)[], reason: string) =>
    call("POST", `/change-sets/${id}/waive`, { findings, reason });

  it("lets a person waive a finding, which then no longer blocks", async () => {
    const id = await draft("4242");
    const first = await call("POST", `/change-sets/${id}/validate`);
    const findingId = first.body.findings[0]?.id;
    expect((await waive(id, [findingId], " ")).status).toBe(400);
    expect((await waive(id, [], "Code list is outdated")).status).toBe(400);

    const waived = await waive(id, [findingId], "Code list is outdated");
    expect(waived.status).toBe(200);
    expect(waived.body.changeSet.status).toBe("validated");
    expect(waived.body.findings).toMatchObject([
      { status: "waived", waiverReason: "Code list is outdated" },
    ]);
    expect((await call("POST", `/change-sets/${id}/validate`)).body.findings).toMatchObject([
      { status: "waived" },
    ]);
    expect((await call("POST", `/change-sets/${id}/commit`)).status).toBe(200);
    expect(await waive(id, [findingId], "Too late")).toMatchObject({
      status: 409,
      body: { error: "This change set is committed and can no longer change." },
    });
  });

  it("waives findings of one kind together, and none when one of them is not open", async () => {
    const id = await draft("4242");
    const twice = setFunction("4242");
    const [value] = twice.params.values;
    const params = { ...twice.params, values: [value, value] };
    await call("POST", `/change-sets/${id}/operations`, { ...twice, params });
    const { findings } = (await call("POST", `/change-sets/${id}/validate`)).body;
    expect(findings).toHaveLength(2);
    expect(new Set(findings.map((f) => f.kind)).size).toBe(1);

    const [one, other] = findings.map((f) => f.id);
    const unknown = "00000000-0000-0000-0000-00000000dead";
    expect(await waive(id, [one, unknown], "Known")).toMatchObject({
      status: 409,
      body: {
        error:
          "These findings changed in the meantime. Close the change set and open it again to see them.",
      },
    });
    expect((await call("GET", `/change-sets/${id}`)).body.findings).toMatchObject([
      { status: "open" },
      { status: "open" },
    ]);
    const waived = await waive(id, [one, other], "Known");
    expect(waived.body.findings.map((f) => f.status)).toEqual(["waived", "waived"]);
    expect(waived.body.changeSet.status).toBe("validated");
  });

  it("will not let a person waive the missing-source finding, nor others along with it", async () => {
    const created = await call("POST", "/change-sets", { intent: "No evidence" });
    const id = created.body.changeSet.id;
    await call("POST", `/change-sets/${id}/operations`, setFunction("4242"));
    const { findings } = (await call("POST", `/change-sets/${id}/validate`)).body;
    expect(findings.map((f) => [f.ruleId, f.waivable])).toEqual(
      expect.arrayContaining([
        ["provenance.change-set-source", false],
        ["semantic.codelist-value", true],
      ]),
    );
    const refused = await waive(
      id,
      findings.map((f) => f.id),
      "Trust me",
    );
    expect(refused).toMatchObject({
      status: 409,
      body: { error: "This finding cannot be accepted: fix it." },
    });
    const { body } = await call("GET", `/change-sets/${id}`);
    expect(body.findings.map((f) => f.status)).toEqual(["open", "open"]);
  });

  it("reopens a validated change set when an operation is appended", async () => {
    const id = await draft();
    await call("POST", `/change-sets/${id}/validate`);
    const appended = await call("POST", `/change-sets/${id}/operations`, setFunction("1010"));
    expect(appended.body.changeSet).toMatchObject({ status: "draft" });
    expect(appended.body.changeSet.operations).toHaveLength(2);
  });

  it("appends several operations at once, or none when one is malformed", async () => {
    const id = await draft();
    const refused = await editing.appendAll("Ada Surveyor", id, [
      setFunction("1010"),
      { name: "drop", params: {} },
    ]);
    expect(refused).toMatchObject({ ok: false, error: "There is no operation called drop." });
    const both = await editing.appendAll("Ada Surveyor", id, [
      setFunction("1010"),
      setFunction("1020"),
    ]);
    expect(both.ok && both.value.changeSet.operations.map((o) => o.seq)).toEqual([1, 2, 3]);
  });

  it("refuses malformed operations and unknown change sets", async () => {
    const id = await draft();
    const bad = await call("POST", `/change-sets/${id}/operations`, { name: "drop", params: {} });
    expect(bad).toMatchObject({
      status: 400,
      body: { error: "There is no operation called drop." },
    });
    const missing = await call(
      "POST",
      "/change-sets/00000000-0000-0000-0000-999999999999/validate",
    );
    expect(missing.status).toBe(404);
  });

  it("will not commit a change set whose edits were all reverted", async () => {
    const id = await draft();
    await call("POST", `/change-sets/${id}/operations`, {
      name: "revert-property",
      params: { objectids: ["epsq-test-building"], property: "bldg:function" },
    });
    await call("POST", `/change-sets/${id}/validate`);
    expect(await call("POST", `/change-sets/${id}/commit`)).toMatchObject({
      status: 409,
      body: { error: "This change set changes nothing yet." },
    });
  });

  it("freezes rejected change sets", async () => {
    const id = await draft();
    expect((await call("POST", `/change-sets/${id}/reject`)).body.changeSet.status).toBe(
      "rejected",
    );
    const after = await call("POST", `/change-sets/${id}/operations`, setFunction("1010"));
    expect(after).toMatchObject({ status: 409 });
  });
});
