/**
 * Importing a file as a draft change set, the same way for every kind of file: the server
 * inspects it, the person chooses what to import, and the draft opens with the file as its
 * source. Nothing is written before the person says so. Each kind adds its own choices.
 */
import { collectCreations, type NewFeature } from "@epsq/core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { sendForm } from "./api.ts";
import type { ChangeSetView } from "./api-types.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";

/** What every panel importing a file is given. */
export interface FileImportProps {
  readonly file: File;
  readonly onClose: () => void;
  /** Show the first feature the draft creates. */
  readonly onShow: (feature: NewFeature) => void;
}

/** Sending what the person chose of the inspected file. */
export interface DraftSender {
  readonly busy: boolean;
  /** Create the draft for `intent`; `mapping` says what to import and as what. */
  readonly create: (intent: string, mapping: unknown) => void;
}

/** The panel of one file: inspected at `{path}/inspect`, then drafted at `path`. */
export function FileImportPanel<Inspection>(
  props: FileImportProps & {
    readonly title: string;
    readonly path: string;
    /** The form field the server reads the file from. */
    readonly field: "file" | "package";
    /** The two waits, as the activity monitor names them. */
    readonly inspecting: string;
    readonly importing: string;
    /** Said beside the file's name once it is read. */
    readonly about?: (inspection: Inspection) => string;
    /** Another way to use the file. */
    readonly instead?: ReactNode;
    readonly children: (inspection: Inspection, draft: DraftSender) => ReactNode;
  },
) {
  const { file, field, path } = props;
  const editing = useEditing();
  const heading = useRef<HTMLHeadingElement>(null);
  const [inspection, setInspection] = useState<Inspection>();
  const [problem, setProblem] = useState<{ message: string; details: readonly string[] }>();
  const [busy, setBusy] = useState(false);
  usePendingActivity(props.inspecting, inspection === undefined && problem === undefined);
  usePendingActivity(props.importing, busy);

  useEffect(() => heading.current?.focus(), []);

  useEffect(() => {
    let current = true;
    const body = new FormData();
    body.set(field, file);
    void sendForm<Inspection>(`${path}/inspect`, body).then((answer) => {
      if (!current) return;
      if (answer.ok) setInspection(answer.data);
      else setProblem(answer);
    });
    return () => {
      current = false;
    };
  }, [file, field, path]);

  async function create(intent: string, mapping: unknown) {
    setBusy(true);
    setProblem(undefined);
    const body = new FormData();
    body.set(field, file);
    body.set("intent", intent);
    body.set("mapping", JSON.stringify(mapping));
    const answer = await sendForm<ChangeSetView>(path, body);
    setBusy(false);
    if (!answer.ok) {
      setProblem(answer);
      return;
    }
    editing.openChangeSet(answer.data.changeSet.id);
    const first = [...collectCreations(answer.data.changeSet.operations).values()][0];
    if (first !== undefined) props.onShow(first);
    props.onClose();
  }

  return (
    <section
      className="import-panel"
      aria-labelledby="import-title"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        props.onClose();
      }}
    >
      <header className="import-header">
        <h3 id="import-title" ref={heading} tabIndex={-1}>
          {props.title}
        </h3>
        <button type="button" className="button" onClick={props.onClose}>
          Cancel
        </button>
      </header>
      <p className="muted">
        {file.name}
        {inspection !== undefined && props.about !== undefined && ` · ${props.about(inspection)}`}
      </p>
      {props.instead}

      {problem !== undefined && (
        <div className="import-problem" role="alert">
          <p>{problem.message}</p>
          {problem.details.length > 0 && (
            <ul>
              {problem.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {inspection === undefined && problem === undefined && (
        <p className="muted">Reading the file…</p>
      )}
      {inspection !== undefined &&
        props.children(inspection, {
          busy,
          create: (intent, mapping) => void create(intent, mapping),
        })}
    </section>
  );
}

/** The form of an inspected file: a kind's own choices, the intent, and the import button. */
export function ImportForm(props: {
  readonly draft: DraftSender;
  /** The intent proposed for the change set. */
  readonly intent: string;
  /** What the button does: "Import 3 buildings". */
  readonly action: string;
  readonly ready: boolean;
  readonly mapping: () => unknown;
  readonly children: ReactNode;
}) {
  const [intent, setIntent] = useState(props.intent);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        props.draft.create(intent, props.mapping());
      }}
    >
      {props.children}
      <label className="import-intent">
        <span className="muted">What is this import for?</span>
        <input
          className="input"
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
          required
        />
      </label>
      <p className="support">
        Creates a <Term topic="change-set">change set</Term> with this file as its source.{" "}
        <Term topic="import">About importing</Term>
      </p>
      <div className="import-actions">
        <button
          type="submit"
          className="button primary"
          disabled={props.draft.busy || !props.ready}
        >
          {props.action}
        </button>
      </div>
    </form>
  );
}

/** What of a file cannot be imported and why, folded under how much it is. */
export function Unimportable(props: {
  readonly items: readonly { readonly key: string | number; name: string; problem: string }[];
  /** Unfolded, when nothing of the file can be imported. */
  readonly open?: boolean;
}) {
  if (props.items.length === 0) return null;
  return (
    <details className="inspector-more" open={props.open === true}>
      <summary>
        {props.items.length === 1
          ? "1 feature cannot be imported"
          : `${props.items.length.toLocaleString()} features cannot be imported`}
      </summary>
      <ul className="import-skipped">
        {props.items.map((item) => (
          <li key={item.key}>
            <strong>{item.name}</strong> <span className="muted">{item.problem}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
