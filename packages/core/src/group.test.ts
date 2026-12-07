import { describe, expect, it } from "vitest";
import type { PropertyValue } from "./feature.ts";
import {
  changedMembers,
  GROUP,
  groupOperations,
  groupProblem,
  membersOfInputs,
  membersOfValues,
  membersOperation,
  membersProblem,
  memberValues,
} from "./group.ts";
import { parseOperation } from "./operations.ts";

const group = { objectid: "g1", name: " Block 12 ", members: ["B1", "B2"], role: "corner" };

describe("groupOperations", () => {
  it("creates the group, names it and lists its members with their role", () => {
    const operations = groupOperations(group);
    expect(operations.map((o) => o.name)).toEqual([
      "create-feature",
      "set-property",
      "set-property",
    ]);
    expect(operations[0]?.params).toMatchObject({
      feature: { objectid: "g1", className: GROUP.className, geometries: [], children: [] },
      generator: { tool: GROUP.tool, inputs: { members: 2, role: "corner" } },
    });
    expect(operations[1]?.params).toMatchObject({ values: [{ value: "Block 12" }] });
    expect(operations[2]?.params).toMatchObject({
      property: GROUP.member,
      values: [
        {
          type: "grp:Role",
          children: [
            { name: "grp:groupMember", value: "B1" },
            { name: "grp:role", value: "corner" },
          ],
        },
        { children: [{ value: "B2" }, { value: "corner" }] },
      ],
    });
    // What the tool makes is what the journal accepts back.
    for (const o of operations) expect(parseOperation(o.name, o.params).ok).toBe(true);
  });

  it("leaves the role out when none is given", () => {
    const [, , members] = groupOperations({ ...group, role: "" });
    expect(JSON.stringify(members?.params)).not.toContain("grp:role");
  });
});

describe("groupProblem", () => {
  it("needs a name and distinct members", () => {
    expect(groupProblem(group)).toBeUndefined();
    expect(groupProblem({ ...group, name: " " })).toBe("A group needs a name.");
    expect(groupProblem({ ...group, members: [] })).toBe("A group needs at least one member.");
    expect(groupProblem({ ...group, members: ["B1", "B1"] })).toBe("Members repeat a feature.");
  });
});

describe("members", () => {
  const members = [{ objectid: "B1", role: "corner" }, { objectid: "B2" }];

  it("reads back from drafted values what it wrote", () => {
    expect(membersOfInputs(memberValues(members))).toEqual(members);
  });

  it("reads stored values by their reference, with the role beside it", () => {
    const value = (objectid: string, role?: string): PropertyValue => ({
      id: 1,
      name: GROUP.member,
      qualifiers: [],
      children: [
        {
          id: 2,
          name: GROUP.member,
          qualifiers: [],
          children: [],
          reference: {
            kind: "feature",
            relation: "relates",
            feature: { id: 9, objectid, className: "bldg:Building" },
          },
        },
        ...(role === undefined
          ? []
          : [{ id: 3, name: "grp:role", value: role, qualifiers: [], children: [] }]),
      ],
    });
    expect(membersOfValues([value("B1", "corner"), value("B2")])).toEqual(members);
  });

  it("adds new members at the end with the role, keeps the others and their roles", () => {
    expect(changedMembers(members, { add: ["B2", "B3", "B3"], role: " school " })).toEqual([
      ...members,
      { objectid: "B3", role: "school" },
    ]);
  });

  it("takes members out", () => {
    expect(changedMembers(members, { remove: ["B1", "X"] })).toEqual([{ objectid: "B2" }]);
  });

  it("refuses a group left with no member", () => {
    expect(membersProblem(changedMembers(members, { remove: ["B1", "B2"] }))).toMatch(
      /at least one/,
    );
    expect(membersProblem(members)).toBeUndefined();
  });

  it("replaces the list in one operation the journal accepts", () => {
    const operation = membersOperation("g1", members);
    expect(operation.params).toMatchObject({ objectids: ["g1"], property: GROUP.member });
    expect(parseOperation(operation.name, operation.params).ok).toBe(true);
  });
});
