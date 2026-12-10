/**
 * Several selected features: what they share, what they lack, and their members.
 */
import { collectEdits, MAX_OBJECTIDS, type PropertyInput } from "@epsq/core";
import { classLabel, label } from "@epsq/schema";
import { useCallback, useEffect, useState } from "react";
import { useBeginActivity, useTrackActivity } from "./activity.tsx";
import { get, type Resource, type Sent, send } from "./api.ts";
import type { ClassPropertyView, RequirementCount } from "./api-types.ts";
import type { Member } from "./Completeness.tsx";
import { useEditing } from "./editing.tsx";
import { ClassTile } from "./face.tsx";
import { useOptionLabel } from "./help.tsx";
import { FeatureHeader } from "./Inspector.tsx";
import { Chip, IconButton, Section, Sheet, SheetRow } from "./inspector-parts.tsx";
import { AddProperty } from "./Properties.tsx";
import { PropertyEditor } from "./PropertyEditor.tsx";
import { InputValue, PropertyTerm } from "./PropertyValues.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

/**
 * Several features at once (docs/ux/revision-plan.md, R12): what they are, the values the open
 * change set gives all of them, and a property to set on all, as one operation. This is the
 * bulk edit, driven by the selection.
 */
export function ManyInspector(props: {
  readonly members: readonly Member[];
  /** Narrow the selection to some of its members, or to one. */
  readonly onSelect: (members: readonly Member[]) => void;
  readonly onSelectMissing: (members: readonly Member[]) => void;
  readonly onShow: () => void;
  readonly onClear: () => void;
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
}) {
  const { members } = props;
  const editing = useEditing();
  const optionLabel = useOptionLabel();
  const [adding, setAdding] = useState<string>();
  const byClass = Map.groupBy(members, (m) => m.className);
  const read = useClassViews([...byClass.keys()]);
  const views = read?.status === "ok" ? read.data : undefined;
  const objectids = members.map((m) => m.objectid);
  const tooMany = members.length > MAX_OBJECTIDS;
  // Properties every selected class has and that can be edited, required ones first.
  const first = views === undefined ? [] : ([...views.values()][0] ?? []);
  const common = first
    .filter(
      (v) =>
        v.editable !== undefined &&
        [...(views?.values() ?? [])].every((list) => list.some((w) => w.name === v.name)),
    )
    .sort((a, b) => Number(b.required === true) - Number(a.required === true));
  // Values the change set gives every selected feature alike.
  const edits =
    editing.open === undefined || !editing.canEdit
      ? new Map<string, Map<string, readonly PropertyInput[]>>()
      : collectEdits(editing.open.changeSet.operations);
  const shared = common.flatMap((view) => {
    const values = objectids.map((id) => edits.get(id)?.get(view.name));
    const firstValue = values[0];
    const same =
      firstValue !== undefined &&
      values.every((v) => v !== undefined && JSON.stringify(v) === JSON.stringify(firstValue));
    return same ? [{ view, values: firstValue }] : [];
  });
  const editable = editing.canEdit && editing.registry !== undefined && !tooMany;
  const addingView = common.find((v) => v.name === adding);
  const [only] = byClass.keys();

  return (
    <div className="inspector-body">
      <FeatureHeader
        className={byClass.size === 1 && only !== undefined ? only : "core:AbstractCityObject"}
        name={undefined}
        title={`${members.length.toLocaleString()} features selected`}
        actions={
          <>
            <IconButton icon="frame" label="Frame them in the 3D view" onClick={props.onShow} />
            <IconButton icon="close" label="Clear the selection (Esc)" onClick={props.onClear} />
          </>
        }
        chips={
          <div className="chips">
            {[...byClass].map(([className, list]) => (
              <Chip key={className}>
                <ClassTile className={className} size="sm" />
                {classLabel(className)} {list.length.toLocaleString()}
              </Chip>
            ))}
          </div>
        }
      />

      <SelectionCompleteness members={members} onSelect={props.onSelectMissing} />

      <Section
        id="many-attributes"
        icon="attributes"
        title="Set on all of them"
        explain="A value set here is set on every selected feature, as one change."
        aside={
          editing.readOnly === undefined && editing.open === undefined ? (
            <button
              type="button"
              className="button small"
              onClick={() => props.onNeedChangeSet("Editing values", () => undefined)}
            >
              Start editing
            </button>
          ) : undefined
        }
      >
        {editing.readOnly !== undefined && shared.length === 0 && (
          <p className="muted">Read-only: {editing.readOnly}.</p>
        )}
        {tooMany && (
          <p className="notice" role="note">
            One edit takes at most {MAX_OBJECTIDS.toLocaleString()} features: select fewer.
          </p>
        )}
        {shared.length > 0 && (
          <Sheet>
            {shared.map(({ view, values }) => (
              <SheetRow
                key={view.name}
                tone="draft"
                name={label(view.name)}
                term={<PropertyTerm name={view.name} />}
                value={
                  <span className="values">
                    <Chip tone="draft">draft</Chip>
                    {values.map((value) => (
                      <InputValue
                        key={JSON.stringify(value)}
                        value={value}
                        registry={editing.registry}
                        top={view.name}
                      />
                    ))}
                  </span>
                }
                actions={
                  editing.canEdit ? (
                    <IconButton
                      icon="undo"
                      label={`Drop the edit of ${label(view.name)} from all of them`}
                      onClick={() => void editing.revertProperty(objectids, view.name)}
                    />
                  ) : undefined
                }
              />
            ))}
          </Sheet>
        )}
        {addingView !== undefined && editing.registry !== undefined ? (
          <div className="sheet-editor">
            <PropertyEditor
              property={addingView}
              registry={editing.registry}
              initial={[]}
              busy={editing.busy}
              onSave={async (values) => {
                if (await editing.setProperty(objectids, addingView.name, values)) {
                  setAdding(undefined);
                }
              }}
              onCancel={() => setAdding(undefined)}
            />
          </div>
        ) : (
          editable &&
          common.length > 0 && (
            <AddProperty
              label="Set a property on all…"
              names={common}
              optionLabel={optionLabel}
              onPick={setAdding}
            />
          )
        )}
        {read?.status === "error" ? (
          <ErrorState what="their attributes" message={read.message} retry={read.retry} />
        ) : (
          views === undefined && <Skeleton lines={2} />
        )}
      </Section>

      <Section id="many-members" icon="group" title="Selected" count={members.length}>
        <ul className="member-list">
          {members.slice(0, MEMBERS_LISTED).map((m) => (
            <li key={m.objectid}>
              <button
                type="button"
                className="feature-link member-link"
                title={`Select only ${m.objectid}`}
                onClick={() => props.onSelect([m])}
              >
                <ClassTile className={m.className} size="sm" />
                <span className="feature-link-name">{classLabel(m.className)}</span>
                <span className="muted">{m.objectid}</span>
              </button>
            </li>
          ))}
        </ul>
        {members.length > MEMBERS_LISTED && (
          <p className="support">
            {(members.length - MEMBERS_LISTED).toLocaleString()} more. Narrow the selection to see
            them.
          </p>
        )}
      </Section>
    </div>
  );
}

/** How many selected features the inspector lists by name; beyond, a count. */
const MEMBERS_LISTED = 30;

/**
 * What the profile finds missing in the selection (ADR-0013): per class and required property,
 * how many lack it; each count narrows the selection to them, to fill it in.
 */
function SelectionCompleteness(props: {
  readonly members: readonly Member[];
  readonly onSelect: (members: readonly Member[]) => void;
}) {
  const begin = useBeginActivity();
  const track = useTrackActivity();
  const { profile, dataVersion } = useEditing();
  const [counts, setCounts] = useState<Sent<RequirementCount[]>>();
  const [problem, setProblem] = useState<string>();
  const key = props.members.map((m) => m.objectid).join(" ");
  const required = profile !== undefined && profile.required.length > 0;
  const tooMany = props.members.length > MAX_OBJECTIDS;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the members; data changes reload.
  useEffect(() => {
    if (!required || tooMany) return;
    let current = true;
    const end = begin("Checking selection completeness");
    setCounts(undefined);
    void send<RequirementCount[]>("POST", "/completeness", { objectids: key.split(" ") })
      .then((sent) => {
        if (current) setCounts(sent);
      })
      .finally(end);
    return () => {
      current = false;
      end();
    };
  }, [begin, key, required, tooMany, dataVersion]);
  if (!required || tooMany) return null;

  const lacking = counts?.ok === true ? counts.data.filter((c) => c.missing > 0) : [];
  const narrow = (c: RequirementCount) =>
    track("Finding features with missing values", async () => {
      setProblem(undefined);
      const query = new URLSearchParams({ class: c.className, property: c.property });
      const answer = await get<{ objectids: string[] }>(`/features/select?${query}`);
      if (!answer.ok) {
        setProblem(`Could not find those features: ${answer.message}`);
        return;
      }
      const found = new Set(answer.data.objectids);
      props.onSelect(props.members.filter((m) => found.has(m.objectid)));
    });
  return (
    <Section
      id="many-completeness"
      icon="missing"
      title="Completeness"
      count={counts?.ok === true ? lacking.length || undefined : undefined}
      tone={lacking.length > 0 ? "warning" : undefined}
      explain={`What the profile “${profile.title}” requires and these features lack.`}
    >
      {counts === undefined && <Skeleton lines={2} />}
      {counts?.ok === false && (
        <p className="bar-problem" role="alert">
          Could not count what is missing: {counts.message}
        </p>
      )}
      {counts?.ok === true && lacking.length === 0 && (
        <p className="empty">
          {counts.data.length === 0
            ? "No profile requirements for this selection."
            : "All selected features meet the profile."}
        </p>
      )}
      {lacking.length > 0 && (
        <ul className="missing-list" aria-label="Missing in the selection">
          {lacking.map((c) => (
            <li key={`${c.className} ${c.property}`}>
              <span title={`${c.className} · ${c.property}`}>
                {classLabel(c.className)} · {label(c.property)}
              </span>
              <button
                type="button"
                className="link-button"
                title="Select and frame these features"
                onClick={() => void narrow(c)}
              >
                {c.missing.toLocaleString()} of {c.features.toLocaleString()} missing
              </button>
            </li>
          ))}
        </ul>
      )}
      {problem !== undefined && (
        <p className="bar-problem" role="alert">
          {problem}
        </p>
      )}
    </Section>
  );
}

/** The property views of some classes, by class, once all are loaded, or why they are not. */
function useClassViews(
  classNames: readonly string[],
): Resource<ReadonlyMap<string, readonly ClassPropertyView[]>> | undefined {
  const begin = useBeginActivity();
  const key = classNames.join(" ");
  const [views, setViews] = useState<Resource<ReadonlyMap<string, readonly ClassPropertyView[]>>>();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` runs the reads again.
  useEffect(() => {
    let current = true;
    setViews({ status: "loading" });
    const names = key.split(" ").filter((n) => n !== "");
    const end = begin("Loading property definitions");
    void Promise.all(
      names.map(async (name) => {
        const path = `/registry/classes/${encodeURIComponent(name)}/properties`;
        return [name, await get<ClassPropertyView[]>(path)] as const;
      }),
    )
      .then((loaded) => {
        if (!current) return;
        const failed = loaded.find(([, read]) => !read.ok)?.[1];
        setViews(
          failed !== undefined && !failed.ok
            ? { status: "error", message: failed.message, retry }
            : {
                status: "ok",
                data: new Map(
                  loaded.flatMap(([name, read]) => (read.ok ? [[name, read.data]] : [])),
                ),
              },
        );
      })
      .finally(end);
    return () => {
      current = false;
      end();
    };
  }, [begin, key, attempt, retry]);
  return views;
}
