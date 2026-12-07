/**
 * The group tool (ADR-0019): a CityGML CityObjectGroup (OGC 20-010, CityObjectGroup module)
 * named by the person, whose members are current city objects referenced by objectid. Like a
 * geometry tool it targets one class, declared here once (ADR-0002); the class, its member
 * property and their data types are 3DCityDB v5's names for them.
 */
import { NAME_PROPERTY } from "./feature.ts";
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
    {
      name: "set-property",
      params: {
        objectids,
        property: GROUP.member,
        values: group.members.map((objectid) => ({
          type: "grp:Role",
          children: [
            { name: "grp:groupMember", type: "core:FeatureProperty", value: objectid },
            ...(role === "" ? [] : [{ name: "grp:role", type: "core:String", value: role }]),
          ],
        })),
      },
    },
  ];
}
