/**
 * Groups (ADR-0019) against a real 3DCityDB (the dev stack), in a transaction that is rolled
 * back. Skipped when no database is configured: run with `pnpm test:db`.
 */
import {
  changedMembers,
  collectCreations,
  collectEdits,
  type DomainOperation,
  groupOperations,
  membersOfValues,
  membersOperation,
} from "@epsq/core";
import type { Registry } from "@epsq/schema";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { writeCommit } from "./commit.ts";
import { getFeature } from "./features.ts";
import { loadRegistry } from "./metadata.ts";
import { seedBuilding } from "./test-support.ts";

const configured = process.env.PGHOST !== undefined;
const PERSON = "00000000-0000-0000-0000-00000000ada0";
const FIRST = "00000000-0000-0000-0000-0000000067a1";
const SECOND = "00000000-0000-0000-0000-0000000067a2";

/** Operations as the journal holds them. */
const journal = (operations: readonly DomainOperation[]) =>
  operations.map((o) => ({ name: o.name, params: { ...o.params } }));

describe.skipIf(!configured)("groups on 3DCityDB", () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  let registry: Registry;

  beforeAll(async () => {
    pool = new pg.Pool();
    registry = await loadRegistry(pool);
  });
  afterAll(() => pool?.end());
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query("begin");
    await tx.query("insert into epsq.agent (id, kind, name) values ($1, 'person', 'Ada')", [
      PERSON,
    ]);
    await tx.query(
      `insert into epsq.change_set (id, intent, status, author_id)
       values ($1, 'Group', 'validated', $3), ($2, 'Edit', 'validated', $3)`,
      [FIRST, SECOND, PERSON],
    );
    await seedBuilding(tx);
  });
  afterEach(async () => {
    await tx.query("rollback");
    tx.release();
  });

  const commit = (
    changeSetId: string,
    operations: ReturnType<typeof groupOperations>,
    at: string,
  ) =>
    writeCommit(tx, registry, {
      changeSetId,
      intent: "Group",
      committer: { id: PERSON, name: "Ada" },
      edits: collectEdits(journal(operations)),
      creations: [...collectCreations(journal(operations)).values()],
      reshapes: [],
      splits: [],
      merges: [],
      now: new Date(at),
    });
  const currentId = async (objectid: string) =>
    Number(
      (
        await tx.query<{ id: string }>(
          "select id::text from citydb.feature where objectid = $1 and termination_date is null",
          [objectid],
        )
      ).rows[0]?.id,
    );
  const members = async (objectid: string) => {
    const group = await getFeature(tx, registry, await currentId(objectid));
    return group?.properties
      .filter((p) => p.name === "grp:groupMember")
      .map((p) => {
        const reference = p.children.find((c) => c.name === "grp:groupMember")?.reference;
        const role = p.children.find((c) => c.name === "grp:role")?.value;
        return [reference?.kind === "feature" ? reference.feature.id : undefined, role];
      });
  };

  it("references members by their current row, and follows them when they change", async () => {
    const made = await commit(
      FIRST,
      groupOperations({
        objectid: "epsq-test-group",
        name: "Test block",
        members: ["epsq-test-building", "epsq-test-roof"],
        role: "corner",
      }),
      "2026-12-07T10:00:00Z",
    );
    if (!made.ok) throw new Error(JSON.stringify(made.error));
    const building = await currentId("epsq-test-building");
    const roof = await currentId("epsq-test-roof");
    expect(await members("epsq-test-group")).toEqual([
      [building, "corner"],
      [roof, "corner"],
    ]);
    const stored = await tx.query(
      `select m.val_relation_type from citydb.property p
         join citydb.property m on m.parent_id = p.id and m.name = 'groupMember'
        where p.feature_id = $1`,
      [await currentId("epsq-test-group")],
    );
    expect(stored.rows.map((r) => r.val_relation_type)).toEqual([0, 0]);

    // A member edited later gets a new row; the group still means its current version.
    const edited = await writeCommit(tx, registry, {
      changeSetId: SECOND,
      intent: "Edit",
      committer: { id: PERSON, name: "Ada" },
      edits: collectEdits([
        {
          name: "set-property",
          params: {
            objectids: ["epsq-test-building"],
            property: "core:name",
            values: [{ type: "core:Code", value: "Renamed" }],
          },
        },
      ]),
      creations: [],
      reshapes: [],
      splits: [],
      merges: [],
      now: new Date("2026-12-07T11:00:00Z"),
    });
    if (!edited.ok) throw new Error(JSON.stringify(edited.error));
    const renamed = await currentId("epsq-test-building");
    expect(renamed).not.toBe(building);
    expect((await members("epsq-test-group"))?.[0]).toEqual([renamed, "corner"]);
    // Stored, not only read so: the commit gave the group a new version pointing at the new
    // row, as citydb-tool, which follows rows, needs to export the member.
    const pointed = await tx.query<{ id: string }>(
      `select r.val_feature_id::text as id from citydb.property p
         join citydb.property r on r.parent_id = p.id and r.name = 'groupMember'
        where p.feature_id = $1 order by p.id`,
      [await currentId("epsq-test-group")],
    );
    expect(pointed.rows.map((r) => Number(r.id))).toEqual([
      renamed,
      await currentId("epsq-test-roof"),
    ]);
    // The building with its roof, and the group.
    expect(edited.versions.map((v) => v.objectid).sort()).toEqual([
      "epsq-test-building",
      "epsq-test-group",
      "epsq-test-roof",
    ]);
  });

  it("changes a committed group's members, keeping the others and their roles", async () => {
    const made = await commit(
      FIRST,
      groupOperations({
        objectid: "epsq-test-group",
        name: "Test block",
        members: ["epsq-test-building"],
        role: "corner",
      }),
      "2026-12-07T10:00:00Z",
    );
    if (!made.ok) throw new Error(JSON.stringify(made.error));
    const stored = await getFeature(tx, registry, await currentId("epsq-test-group"));
    const current = membersOfValues(
      stored?.properties.filter((p) => p.name === "grp:groupMember") ?? [],
    );
    expect(current).toEqual([{ objectid: "epsq-test-building", role: "corner" }]);
    const operation = membersOperation(
      "epsq-test-group",
      changedMembers(current, { add: ["epsq-test-roof"], role: "top" }),
    );
    const changed = await writeCommit(tx, registry, {
      changeSetId: SECOND,
      intent: "Edit",
      committer: { id: PERSON, name: "Ada" },
      edits: collectEdits(journal([operation])),
      creations: [],
      reshapes: [],
      splits: [],
      merges: [],
      now: new Date("2026-12-07T11:00:00Z"),
    });
    if (!changed.ok) throw new Error(JSON.stringify(changed.error));
    expect(await members("epsq-test-group")).toEqual([
      [await currentId("epsq-test-building"), "corner"],
      [await currentId("epsq-test-roof"), "top"],
    ]);
  });

  it("refuses a member that is not a current feature", async () => {
    const made = await commit(
      FIRST,
      groupOperations({ objectid: "epsq-test-group", name: "Test", members: ["nowhere"] }),
      "2026-12-07T10:00:00Z",
    );
    expect(made).toMatchObject({
      ok: false,
      error: { code: "invalid-edit", objectid: "epsq-test-group", property: "grp:groupMember" },
    });
  });
});
