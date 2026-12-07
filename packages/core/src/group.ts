/**
 * The group tool (ADR-0019): a CityGML CityObjectGroup (OGC 20-010, CityObjectGroup module)
 * named by the person, whose members are current city objects referenced by objectid. Like a
 * geometry tool it targets one class, declared here once (ADR-0002); the class, its member
 * property and their data types are 3DCityDB v5's names for them.
 */
import type { PropertyInput } from "@epsq/schema";
import { NAME_PROPERTY, type PropertyValue } from "./feature.ts";
import { type DomainOperation, MAX_OBJECTIDS } from "./operations.ts";

export const GROUP = {
  tool: "epsq group",
  version: "1",
  className: "grp:CityObjectGroup",
  member: "grp:groupMember",
} as const;

/** Most members one group gets: one value per member, as many as one edit may touch. */
export const MAX_MEMBERS = MAX_OBJECTIDS;

export interface NewGroup {
  readonly objectid: string;
  readonly name: string;
  readonly members: readonly string[];
  /** The role every member plays in the group, e.g. "landmark"; none when empty. */
  readonly role?: string;
}

/** Why a group cannot be made, or undefined when it can. */
export function groupProblem(group: NewGroup): string | undefined {
  if (group.name.trim() === "") return "A group needs a name.";
  if (group.members.length === 0) return "A group needs at least one member.";
  if (group.members.length > MAX_MEMBERS) return `At most ${MAX_MEMBERS} members.`;
  if (new Set(group.members).size !== group.members.length) return "Members repeat a feature.";
  return undefined;
}

/** A member of a group: the city object it references, and the role it plays there. */
export interface GroupMember {
  readonly objectid: string;
  readonly role?: string;
}

/** The `grp:groupMember` values that list `members`, in their order. */
export function memberValues(members: readonly GroupMember[]): PropertyInput[] {
  return members.map(({ objectid, role }) => ({
    type: "grp:Role",
    children: [
      { name: GROUP.member, type: "core:FeatureProperty", value: objectid },
      ...(role === undefined || role.trim() === ""
        ? []
        : [{ name: "grp:role", type: "core:String", value: role.trim() }]),
    ],
  }));
}

/** The members a group's drafted `grp:groupMember` values list. */
export function membersOfInputs(values: readonly PropertyInput[]): GroupMember[] {
  return values.flatMap((value) => {
    const objectid = value.children?.find((c) => c.name === GROUP.member)?.value;
    const role = value.children?.find((c) => c.name === "grp:role")?.value;
    return typeof objectid === "string"
      ? [{ objectid, ...(typeof role === "string" ? { role } : {}) }]
      : [];
  });
}

/** The members a stored group's `grp:groupMember` values reference. */
export function membersOfValues(values: readonly PropertyValue[]): GroupMember[] {
  return values.flatMap((value) => {
    const member = value.children.find((c) => c.reference?.kind === "feature")?.reference;
    const role = value.children.find((c) => c.name === "grp:role")?.value;
    return member?.kind === "feature"
      ? [{ objectid: member.feature.objectid, ...(typeof role === "string" ? { role } : {}) }]
      : [];
  });
}

/**
 * A group's members after adding `add` (with `role`, at the end, those not members yet) and
 * taking out `remove`; the members kept keep their roles.
 */
export function changedMembers(
  members: readonly GroupMember[],
  change: {
    readonly add?: readonly string[];
    readonly remove?: readonly string[];
    readonly role?: string;
  },
): GroupMember[] {
  const gone = new Set(change.remove ?? []);
  const kept = members.filter((m) => !gone.has(m.objectid));
  const known = new Set(members.map((m) => m.objectid));
  const role = change.role?.trim() ?? "";
  const added = [...new Set(change.add ?? [])]
    .filter((objectid) => !known.has(objectid))
    .map((objectid) => (role === "" ? { objectid } : { objectid, role }));
  return [...kept, ...added];
}

/** Why a group cannot have these members, or undefined when it can. */
export function membersProblem(members: readonly GroupMember[]): string | undefined {
  if (members.length === 0) return "A group keeps at least one member.";
  if (members.length > MAX_MEMBERS) return `At most ${MAX_MEMBERS} members.`;
  return undefined;
}

/** The operation that gives an existing group these members, replacing its list. */
export function membersOperation(
  objectid: string,
  members: readonly GroupMember[],
): DomainOperation {
  return {
    name: "set-property",
    params: { objectids: [objectid], property: GROUP.member, values: memberValues(members) },
  };
}

/** The operations that make the group: the feature, its name and its members. */
export function groupOperations(group: NewGroup): DomainOperation[] {
  const role = group.role?.trim() ?? "";
  const objectids = [group.objectid];
  return [
    {
      name: "create-feature",
      params: {
        feature: {
          objectid: group.objectid,
          className: GROUP.className,
          geometries: [],
          children: [],
        },
        generator: {
          tool: GROUP.tool,
          version: GROUP.version,
          inputs: { members: group.members.length, ...(role === "" ? {} : { role }) },
        },
      },
    },
    {
      name: "set-property",
      params: {
        objectids,
        property: NAME_PROPERTY,
        values: [{ type: "core:Code", value: group.name.trim() }],
      },
    },
    membersOperation(
      group.objectid,
      group.members.map((objectid) => (role === "" ? { objectid } : { objectid, role })),
    ),
  ];
}
