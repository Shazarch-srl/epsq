/**
 * A saved project's settings (roadmap R12): its name and the name approvals record; for a
 * connection, where it reaches its database, a new password, and forgetting it; for a local
 * project, its backup.
 */
import { useId, useState } from "react";
import type { DesktopBridge, ProjectSummary, SettingsInput } from "../desktop-types.ts";

type Busy = "saving" | "backing-up" | "forgetting";

/** The settings of `project`; `onChanged` after anything is saved or forgotten. */
export function ProjectSettings(props: {
  readonly bridge: DesktopBridge;
  readonly project: ProjectSummary;
  /** Whether the project is open in the editor now: changes reach it when it opens next. */
  readonly isOpen: boolean;
  readonly onChanged: () => void;
  readonly onClose: () => void;
}) {
  const { bridge, project } = props;
  const id = useId();
  const [name, setName] = useState(project.name);
  const [person, setPerson] = useState(project.person);
  const [connection, setConnection] = useState(
    project.connection === undefined ? undefined : { ...project.connection, password: "" },
  );
  const [busy, setBusy] = useState<Busy>();
  // Each outcome shows beside the part of the settings it answers.
  const [problem, setProblem] = useState<Said>();
  const [notice, setNotice] = useState<Said>();
  const [confirmForget, setConfirmForget] = useState(false);

  const run = async (what: Busy, action: () => Promise<string | undefined>) => {
    setBusy(what);
    setProblem(undefined);
    setNotice(undefined);
    try {
      const failed = await action();
      setProblem(failed === undefined ? undefined : { about: what, text: failed });
    } catch (error) {
      setProblem({ about: what, text: String(error) });
    } finally {
      setBusy(undefined);
    }
  };

  const save = () =>
    run("saving", async () => {
      const input: SettingsInput = {
        id: project.id,
        name,
        person,
        ...(connection === undefined ? {} : { connection }),
      };
      const outcome = await bridge.saveSettings(input);
      if (!outcome.ok) return outcome.error;
      const text = props.isOpen ? "Saved. The open project uses it when it opens next." : "Saved.";
      setNotice({ about: "saving", text });
      setConnection((c) => (c === undefined ? c : { ...c, password: "" }));
      props.onChanged();
      return undefined;
    });

  const backUp = () =>
    run("backing-up", async () => {
      const outcome = await bridge.backupProject(project.id);
      if (outcome.state === "failed") return outcome.error;
      if (outcome.state === "saved") {
        setNotice({ about: "backing-up", text: `Backed up to ${outcome.file}` });
      }
      return undefined;
    });

  const forget = () =>
    run("forgetting", async () => {
      const outcome = await bridge.forgetConnection(project.id);
      if (!outcome.ok) return outcome.error;
      props.onChanged();
      return undefined;
    });

  const field = (key: "host" | "database" | "user", label: string) =>
    connection !== undefined && (
      <div className="field">
        <label htmlFor={`${id}-${key}`}>{label}</label>
        <input
          id={`${id}-${key}`}
          className="input"
          value={connection[key]}
          disabled={busy !== undefined}
          onChange={(e) => setConnection({ ...connection, [key]: e.target.value })}
        />
      </div>
    );

  return (
    <form
      className="start-form start-project-settings fields"
      aria-label={`Settings of ${project.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy === undefined) void save();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && busy === undefined) props.onClose();
      }}
    >
      <div className="field">
        <label htmlFor={`${id}-name`}>Project name</label>
        <input
          id={`${id}-name`}
          className="input"
          value={name}
          disabled={busy !== undefined}
          onChange={(e) => setName(e.target.value)}
          // biome-ignore lint/a11y/noAutofocus: settings open on their first field, by request.
          autoFocus
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-person`}>Approvals are recorded as</label>
        <input
          id={`${id}-person`}
          className="input"
          value={person}
          disabled={busy !== undefined}
          onChange={(e) => setPerson(e.target.value)}
        />
      </div>
      {connection !== undefined && (
        <>
          <div className="start-form-row">
            {field("host", "Host")}
            <div className="field">
              <label htmlFor={`${id}-port`}>Port</label>
              <input
                id={`${id}-port`}
                className="input"
                type="number"
                value={connection.port}
                disabled={busy !== undefined}
                onChange={(e) => setConnection({ ...connection, port: Number(e.target.value) })}
              />
            </div>
          </div>
          <div className="start-form-row">
            {field("database", "Database")}
            {field("user", "User")}
          </div>
          <div className="field">
            <label htmlFor={`${id}-password`}>Password</label>
            <input
              id={`${id}-password`}
              className="input"
              type="password"
              autoComplete="new-password"
              placeholder="Unchanged"
              value={connection.password}
              disabled={busy !== undefined}
              onChange={(e) => setConnection({ ...connection, password: e.target.value })}
            />
            <span className="support">
              A changed connection is checked, read-only, before it is saved.
            </span>
          </div>
        </>
      )}
      <Outcome about="saving" problem={problem} notice={notice} />
      <div className="editor-actions">
        <button type="submit" className="button primary" disabled={busy !== undefined}>
          {busy === "saving" ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          className="button"
          disabled={busy !== undefined}
          onClick={props.onClose}
        >
          Close
        </button>
      </div>
      {project.kind === "local" ? (
        <div className="field">
          <span className="field-label">Backup</span>
          <span className="field-row">
            <button
              type="button"
              className="button"
              disabled={busy !== undefined}
              onClick={() => void backUp()}
            >
              {busy === "backing-up" ? "Backing up…" : "Back up…"}
            </button>
          </span>
          <span className="support">
            A backup file holds the model and its history. Restore a backup makes it a new project,
            here or on another computer.
          </span>
          <Outcome about="backing-up" problem={problem} notice={notice} />
        </div>
      ) : (
        <div className="field">
          <span className="field-label">Forget this connection</span>
          {confirmForget ? (
            <span className="field-row">
              <button
                type="button"
                className="button"
                disabled={busy !== undefined}
                onClick={() => void forget()}
              >
                {busy === "forgetting" ? "Forgetting…" : "Forget it"}
              </button>
              <button
                type="button"
                className="button"
                disabled={busy !== undefined}
                onClick={() => setConfirmForget(false)}
              >
                Keep it
              </button>
            </span>
          ) : (
            <span className="field-row">
              <button
                type="button"
                className="button"
                disabled={busy !== undefined || props.isOpen}
                onClick={() => setConfirmForget(true)}
              >
                Forget…
              </button>
            </span>
          )}
          <span className="support">
            {props.isOpen
              ? "It is open now: open another project first."
              : "EPSq removes it and its password from this computer. The database is not touched."}
          </span>
          <Outcome about="forgetting" problem={problem} notice={notice} />
        </div>
      )}
    </form>
  );
}

type Said = { readonly about: Busy; readonly text: string } | undefined;

/** The problem or notice of one part of the settings, if the last outcome was about it. */
function Outcome(props: { readonly about: Busy; readonly problem: Said; readonly notice: Said }) {
  if (props.problem?.about === props.about) {
    return (
      <p className="import-problem" role="alert">
        {props.problem.text}
      </p>
    );
  }
  if (props.notice?.about === props.about) {
    return (
      <p className="support" role="status">
        {props.notice.text}
      </p>
    );
  }
  return null;
}
