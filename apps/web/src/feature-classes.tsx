/**
 * Give a selected construction another class (ADR-0028), for data that records it wrongly: a
 * bridge stored as a building. It ends, and a new feature of the chosen class takes its place
 * with its shape and surfaces; what only the old class has is not carried, and is said first.
 */
import { type ChangeClassParams, collectClassChanges, type FeatureSummary } from "@epsq/core";
import { classLabel, faceOf, label } from "@epsq/schema";
import { useCallback, useMemo, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { get } from "./api.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { Choice, ToolActions, ToolHeader, ToolProblems } from "./tool-parts.tsx";

/** A class the feature can take, with what it drops or why it cannot take it. */
type ClassChoice =
  | { readonly className: string; readonly dropped: readonly string[] }
  | { readonly className: string; readonly refusal: string };

export interface FeatureClasser {
  readonly target: FeatureSummary | undefined;
  /** The classes it can take, or why they cannot be read. */
  readonly read:
    | { readonly status: "loading" }
    | { readonly status: "ok"; readonly choices: readonly ClassChoice[] }
    | { readonly status: "error"; readonly message: string }
    | undefined;
  /** The class chosen; undefined until one is. */
  readonly className: string | undefined;
  readonly built:
    | { readonly ok: true; readonly params: ChangeClassParams }
    | { readonly ok: false; readonly problems: string[] }
    | undefined;
  start(target: FeatureSummary): void;
  choose(className: string): void;
  cancel(): void;
  add(): Promise<void>;
}

export function useFeatureClasser(): FeatureClasser {
  const editing = useEditing();
  const [target, setTarget] = useState<FeatureSummary>();
  const [read, setRead] = useState<FeatureClasser["read"]>();
  const [chosen, setChosen] = useState<string>();
  const [newObjectid, setNewObjectid] = useState("");
  usePendingActivity("Loading the classes it can take", read?.status === "loading");

  const operations = editing.open?.changeSet.operations;
  const pending = useMemo(
    () =>
      target === undefined || operations === undefined
        ? undefined
        : collectClassChanges(operations).get(target.objectid),
    [target, operations],
  );
  const className = chosen ?? pending?.className;

  const start = useCallback((next: FeatureSummary) => {
    setTarget(next);
    setChosen(undefined);
    setNewObjectid(`epsq-${crypto.randomUUID()}`);
    setRead({ status: "loading" });
    void get<{ choices: ClassChoice[] }>(`/features/${next.id}/class-change`).then((answer) =>
      setRead(
        answer.ok
          ? { status: "ok", choices: answer.data.choices }
          : {
              status: "error",
              message: `Could not read the classes it can take: ${answer.message}`,
            },
      ),
    );
  }, []);

  const built = useMemo((): FeatureClasser["built"] => {
    if (target === undefined || read?.status !== "ok" || className === undefined) return undefined;
    const choice = read.choices.find((c) => c.className === className);
    if (choice === undefined) return { ok: false, problems: ["It cannot take this class."] };
    if ("refusal" in choice) return { ok: false, problems: [choice.refusal] };
    const { objectid, id } = target;
    const { dropped } = choice;
    return {
      ok: true,
      params: { objectid, baseVersion: id, className, newObjectid, dropped },
    };
  }, [target, read, className, newObjectid]);

  const cancel = useCallback(() => {
    setTarget(undefined);
    setRead(undefined);
    setChosen(undefined);
  }, []);

  return {
    target,
    read,
    className,
    built,
    start,
    choose: setChosen,
    cancel,
    async add() {
      if (built?.ok === true && (await editing.changeClass(built.params))) cancel();
    },
  };
}

/** The tool's panel in the inspector column. */
export function FeatureClassPanel(props: { readonly classer: FeatureClasser }) {
  const { classer } = props;
  const { target, read, built } = classer;
  const { open } = useEditing();
  if (target === undefined) return null;
  const replacing =
    open !== undefined && collectClassChanges(open.changeSet.operations).has(target.objectid);
  const dropped = built?.ok === true ? built.params.dropped : [];
  const oldClass = classLabel(target.className).toLowerCase();
  const newClass = classLabel(classer.className ?? "").toLowerCase();
  return (
    <section className="new-building" aria-labelledby="feature-class-title">
      <ToolHeader
        id="feature-class-title"
        className={target.className}
        replacing
        verb="Change the class of the"
        step={target.name ?? target.objectid}
      />
      <p className="muted">
        A feature keeps its class for its whole life, so this one ends and a{" "}
        <Term topic="feature-class">new feature of the chosen class</Term>, with a new object ID,
        takes its place. Its shape, surfaces, openings, textures and attributes go with it, and its
        history says where it comes from.
      </p>
      {read?.status === "loading" && <p className="muted">Reading the classes it can take…</p>}
      {read?.status === "error" && <ToolProblems problems={[read.message]} />}
      {read?.status === "ok" && (
        <form
          className="fields"
          aria-label="New class"
          onSubmit={(event) => {
            event.preventDefault();
            void classer.add();
          }}
        >
          <Choice
            legend="New class"
            name="feature-class"
            value={classer.className ?? ""}
            options={read.choices.map(({ className }) => ({
              value: className,
              label: classLabel(className),
              icon: faceOf(className).icon,
            }))}
            onChange={classer.choose}
          />
          {dropped.length > 0 && (
            <p className="muted">
              Its {AND.format(dropped.map((d) => label(d).toLowerCase()))}{" "}
              {dropped.length === 1 ? "is an attribute" : "are attributes"} of a {oldClass}, not of
              a {newClass}: the new feature does without, and this version keeps them in its
              history.
            </p>
          )}
          <ToolProblems problems={built?.ok === false ? built.problems : []} />
          <ToolActions replacing={replacing} ready={built?.ok === true} onCancel={classer.cancel} />
        </form>
      )}
      {read?.status !== "ok" && (
        <div className="editor-actions">
          <button type="button" className="link-button" onClick={classer.cancel}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}

const AND = new Intl.ListFormat("en", { type: "conjunction" });
