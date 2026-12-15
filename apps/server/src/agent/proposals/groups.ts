/**
 * Groups a model proposes (CityGML CityObjectGroup, ADR-0019): new ones of current features,
 * and members added to or taken out of current ones.
 */
import {
  changedMembers,
  err,
  GROUP,
  groupOperations,
  groupProblem,
  membersOfValues,
  membersOperation,
  membersProblem,
  ok,
} from "@epsq/core";
import { list, text } from "../tool.ts";
import type { ProposalKind } from "./kind.ts";

/** `groups`: each a new group of current features. */
export const GROUPS: ProposalKind = {
  key: "groups",
  schema: {
    type: "array",
    description:
      "Make a group (CityGML CityObjectGroup) of current features: a named feature whose " +
      "members are referenced by objectid and keep their identity.",
    items: {
      type: "object",
      required: ["name", "members"],
      properties: {
        name: { type: "string" },
        members: { type: "array", items: { type: "string" }, minItems: 1 },
        role: { type: "string", description: "What every member is in the group." },
      },
    },
  },
  async propose(item, deps) {
    const group = {
      objectid: `epsq-${deps.newId()}`,
      name: text(item.name),
      members: list(item.members).map(text),
      role: text(item.role),
    };
    const problem = groupProblem(group);
    return problem === undefined ? ok(groupOperations(group)) : err(problem);
  },
};

/** `groupMembers`: members added to or taken out of a current group. */
export const GROUP_MEMBERS: ProposalKind = {
  key: "groupMembers",
  schema: {
    type: "array",
    description:
      "Change the members of a current group (CityObjectGroup): add current features, " +
      "take members out. The members kept keep their roles; a group keeps at least one.",
    items: {
      type: "object",
      required: ["group"],
      properties: {
        group: { type: "string", description: "The group's objectid." },
        add: { type: "array", items: { type: "string" } },
        remove: { type: "array", items: { type: "string" } },
        role: { type: "string", description: "What every added member is in the group." },
      },
    },
  },
  async propose(item, deps) {
    const objectid = text(item.group);
    const found = await deps.current(objectid);
    const feature = found === undefined ? undefined : await deps.store.getFeature(found.id);
    if (feature === undefined || feature.className !== GROUP.className) {
      return err(`${objectid} is not a current group.`);
    }
    const members = changedMembers(
      membersOfValues(feature.properties.filter((p) => p.name === GROUP.member)),
      { add: list(item.add).map(text), remove: list(item.remove).map(text), role: text(item.role) },
    );
    const problem = membersProblem(members);
    return problem === undefined ? ok([membersOperation(objectid, members)]) : err(problem);
  },
};
