import { describe, expect, it } from "vitest";
import { GROUP, groupOperations, groupProblem } from "./group.ts";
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
