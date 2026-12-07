/**
 * Group the selection (ADR-0019): the features selected together become the members of a new
 * CityObjectGroup the person names, referenced by object ID; the group goes into the change set.
 */
import { GROUP, groupProblem } from "@epsq/core";
import { classLabel } from "@epsq/schema";
import { useCallback, useState } from "react";
import type { Member } from "./Completeness.tsx";
import { useEditing } from "./editing.tsx";
import { ClassTile } from "./face.tsx";
import { Term } from "./help.tsx";
import { Chip } from "./inspector-parts.tsx";
import { ToolActions, ToolHeader, ToolProblems } from "./tool-parts.tsx";

export interface Grouper {
  readonly members: readonly Member[];
  readonly name: string;
  readonly role: string;
  /** Why the group cannot be added yet; undefined when it can. */
  readonly problem: string | undefined;
  start(members: readonly Member[]): void;
  setName(name: string): void;
  setRole(role: string): void;
  cancel(): void;
  add(): Promise<void>;
}

const NONE: readonly Member[] = [];

export function useGrouper(onMade: (objectid: string) => void): Grouper {
  const editing = useEditing();
  const [members, setMembers] = useState<readonly Member[]>(NONE);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const cancel = useCallback(() => {
    setMembers(NONE);
    setName("");
    setRole("");
  }, []);
  const group = {
    objectid: "",
    name,
    members: members.map((m) => m.objectid),
    role,
  };
  return {
    members,
    name,
    role,
    problem: groupProblem(group),
    start: setMembers,
    setName,
    setRole,
    cancel,
    async add() {
      if (groupProblem(group) !== undefined) return;
      const objectid = `epsq-${crypto.randomUUID()}`;
      if (await editing.makeGroup({ ...group, objectid })) {
        cancel();
        onMade(objectid);
      }
    },
  };
}

/** The tool's panel in the inspector column. */
export function GroupPanel(props: { readonly grouper: Grouper }) {
  const { grouper } = props;
  const { members } = grouper;
  if (members.length === 0) return null;
  const byClass = Map.groupBy(members, (m) => m.className);
  return (
    <section className="new-building" aria-labelledby="group-title">
      <ToolHeader
        id="group-title"
        className={GROUP.className}
        replacing={false}
        step={`Of the ${members.length.toLocaleString()} selected features`}
      />
      <p className="muted">
        A <Term topic="group">group</Term> is a feature of its own that lists its members. They keep
        their object IDs and are referenced, not copied: a member edited later stays in the group.
      </p>
      <div className="chips">
        {[...byClass].map(([className, list]) => (
          <Chip key={className}>
            <ClassTile className={className} size="sm" />
            {classLabel(className)} {list.length.toLocaleString()}
          </Chip>
        ))}
      </div>
      <form
        className="fields"
        aria-label="New group"
        onSubmit={(event) => {
          event.preventDefault();
          void grouper.add();
        }}
      >
        <div className="field">
          <label htmlFor="group-name">
            Name <span className="muted">· How the group is listed, e.g. “Block 12”.</span>
          </label>
          <input
            id="group-name"
            className="input"
            value={grouper.name}
            onChange={(e) => grouper.setName(e.target.value)}
            // biome-ignore lint/a11y/noAutofocus: the tool opens to take the name first.
            autoFocus
          />
        </div>
        <details className="inspector-more">
          <summary>Role of the members</summary>
          <div className="field">
            <label htmlFor="group-role">
              Role <span className="muted">· What each member is in the group, e.g. “school”.</span>
            </label>
            <input
              id="group-role"
              className="input"
              value={grouper.role}
              onChange={(e) => grouper.setRole(e.target.value)}
            />
          </div>
        </details>
        <ToolProblems
          problems={grouper.name === "" || grouper.problem === undefined ? [] : [grouper.problem]}
        />
        <ToolActions
          replacing={false}
          ready={grouper.problem === undefined}
          onCancel={grouper.cancel}
        />
      </form>
    </section>
  );
}
