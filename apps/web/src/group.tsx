/**
 * Group the selection (ADR-0019): the features selected together become the members of a new
 * CityObjectGroup the person names, referenced by object ID; the group goes into the change set.
 * With one group among them, the others are added to it or taken out of it instead.
 */
import {
  changedMembers,
  collectEdits,
  type FeatureDetail,
  GROUP,
  type GroupMember,
  groupProblem,
  membersOfInputs,
  membersOfValues,
  membersProblem,
  memberValues,
  NAME_PROPERTY,
} from "@epsq/core";
import { classLabel } from "@epsq/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { useResource } from "./api.ts";
import { plural } from "./ChangeSetPanel.tsx";
import type { Member } from "./Completeness.tsx";
import { useEditing } from "./editing.tsx";
import { ClassTile } from "./face.tsx";
import { Term } from "./help.tsx";
import { Chip } from "./inspector-parts.tsx";
import { ErrorState, Skeleton } from "./states.tsx";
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
  /** Gives the existing group `objectid` these members, replacing its list. */
  change(objectid: string, members: readonly GroupMember[]): Promise<void>;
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
  // The group is made in the open change set: closing or leaving it ends the tool, as it ends
  // the drafts the panel shows. Starting one from the panel keeps the tool open.
  const openId = editing.open?.changeSet.id;
  const lastOpen = useRef(openId);
  useEffect(() => {
    if (lastOpen.current !== undefined && lastOpen.current !== openId) cancel();
    lastOpen.current = openId;
  }, [openId, cancel]);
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
    async change(objectid, next) {
      if (membersProblem(next) !== undefined) return;
      if (await editing.setProperty([objectid], GROUP.member, memberValues(next))) cancel();
    },
  };
}

/** The tool's panel in the inspector column. */
export function GroupPanel(props: { readonly grouper: Grouper }) {
  const { members } = props.grouper;
  const [making, setMaking] = useState(false);
  const groups = members.filter((m) => m.className === GROUP.className);
  const target = groups.length === 1 && members.length > 1 ? groups[0] : undefined;
  if (members.length === 0) return null;
  return target === undefined || making ? (
    <NewGroup grouper={props.grouper} />
  ) : (
    <ChangeGroup
      grouper={props.grouper}
      target={target}
      others={members.filter((m) => m !== target)}
      onNew={() => setMaking(true)}
    />
  );
}

/** One group selected with other features: add them to it, or take them out. */
function ChangeGroup(props: {
  readonly grouper: Grouper;
  readonly target: Member;
  readonly others: readonly Member[];
  readonly onNew: () => void;
}) {
  const { grouper, target, others } = props;
  const editing = useEditing();
  const [role, setRole] = useState("");
  const stored = useResource<FeatureDetail>(
    target.id === undefined ? null : `/features/${target.id}`,
    "Loading group details",
    editing.dataVersion,
  );
  // Members drafted in the open change set stand for the stored ones, as in the inspector.
  const drafts =
    editing.open !== undefined && editing.canEdit
      ? collectEdits(editing.open.changeSet.operations).get(target.objectid)
      : undefined;
  const draftedMembers = drafts?.get(GROUP.member);
  const draftedName = drafts?.get(NAME_PROPERTY)?.[0]?.value;
  if (draftedMembers === undefined && stored?.status === "error") {
    return <ErrorState what="the group" message={stored.message} retry={stored.retry} />;
  }
  if (draftedMembers === undefined && stored?.status !== "ok") return <Skeleton lines={4} />;
  const current =
    draftedMembers !== undefined
      ? membersOfInputs(draftedMembers)
      : stored?.status === "ok"
        ? membersOfValues(stored.data.properties.filter((p) => p.name === GROUP.member))
        : [];
  const name = draftedName ?? (stored?.status === "ok" ? stored.data.name : undefined);
  const known = new Set(current.map((m) => m.objectid));
  const toAdd = others.filter((m) => !known.has(m.objectid));
  const toRemove = others.filter((m) => known.has(m.objectid));
  const added = changedMembers(current, { add: toAdd.map((m) => m.objectid), role });
  const removed = changedMembers(current, { remove: toRemove.map((m) => m.objectid) });
  const removeProblem = toRemove.length === 0 ? undefined : membersProblem(removed);
  return (
    <section className="new-building" aria-labelledby="group-title">
      <ToolHeader
        id="group-title"
        className={GROUP.className}
        replacing={false}
        verb="Change"
        step={`${name === undefined ? "This group" : `“${name}”`}, ${plural(current.length, "member")}`}
      />
      <form
        className="fields"
        aria-label="Change the group's members"
        onSubmit={(event) => {
          event.preventDefault();
          if (toAdd.length > 0) void grouper.change(target.objectid, added);
        }}
      >
        {toAdd.length > 0 && (
          <>
            <p>Not in the group yet:</p>
            <ClassChips members={toAdd} />
            <details className="inspector-more">
              <summary>Role of the new members</summary>
              <div className="field">
                <label htmlFor="group-role">
                  Role <span className="muted">· What each is in the group, e.g. “school”.</span>
                </label>
                <input
                  id="group-role"
                  className="input"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                />
              </div>
            </details>
          </>
        )}
        {toRemove.length > 0 && (
          <>
            <p>Already members:</p>
            <ClassChips members={toRemove} />
          </>
        )}
        <ToolProblems problems={removeProblem === undefined ? [] : [removeProblem]} />
        <div className="editor-actions">
          {toAdd.length > 0 && (
            <button type="submit" className="button primary" disabled={editing.busy}>
              Add {plural(toAdd.length, "member")}
            </button>
          )}
          {toRemove.length > 0 && (
            <button
              type="button"
              className={toAdd.length > 0 ? "button" : "button primary"}
              disabled={editing.busy || removeProblem !== undefined}
              onClick={() => void grouper.change(target.objectid, removed)}
            >
              Take out {plural(toRemove.length, "member")}
            </button>
          )}
          <button type="button" className="link-button" onClick={grouper.cancel}>
            Cancel
          </button>
        </div>
        <button type="button" className="link-button" onClick={props.onNew}>
          Make a new group of all {grouper.members.length} instead
        </button>
      </form>
    </section>
  );
}

function ClassChips(props: { readonly members: readonly Member[] }) {
  return (
    <div className="chips">
      {[...Map.groupBy(props.members, (m) => m.className)].map(([className, list]) => (
        <Chip key={className}>
          <ClassTile className={className} size="sm" />
          {classLabel(className)} {list.length.toLocaleString()}
        </Chip>
      ))}
    </div>
  );
}

/** The selected features become the members of a new group. */
function NewGroup(props: { readonly grouper: Grouper }) {
  const { grouper } = props;
  const { members } = grouper;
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
      <ClassChips members={members} />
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
