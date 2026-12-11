/**
 * Restore a backup (roadmap R12): a local project's backup becomes a new local project, with
 * the model, its history and its CRS; the person names it and says whose approvals it records.
 */
import { useEffect, useId, useRef, useState } from "react";
import type { BackupChoice, DesktopBridge } from "../desktop-types.ts";

/** The restore form; it opens on the file dialog, and closes if the person cancels that. */
export function RestoreBackup(props: {
  readonly bridge: DesktopBridge;
  readonly accountName: string;
  readonly onCancel: () => void;
}) {
  const { bridge, onCancel } = props;
  const id = useId();
  const [backup, setBackup] = useState<BackupChoice>();
  const [name, setName] = useState("");
  const [person, setPerson] = useState(props.accountName);
  const [busy, setBusy] = useState<"choosing" | "restoring">();
  const [problem, setProblem] = useState<string>();
  const asked = useRef(false);

  const choose = async (first: boolean) => {
    setBusy("choosing");
    try {
      const chosen = await bridge.chooseBackup();
      if (chosen !== undefined) {
        setBackup(chosen);
        setName(chosen.name);
      } else if (first) {
        onCancel();
      }
    } catch (error) {
      setProblem(String(error));
    } finally {
      setBusy(undefined);
    }
  };

  // The action that opened this form asked for a file: ask once, on opening.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the form opens.
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void choose(true);
  }, []);

  const why =
    backup === undefined
      ? "Choose the backup."
      : name.trim() === ""
        ? "Name the project."
        : person.trim() === ""
          ? "Give the name approvals record."
          : undefined;

  const restore = async () => {
    if (backup === undefined) return;
    setBusy("restoring");
    setProblem(undefined);
    try {
      const outcome = await bridge.restoreBackup({ file: backup.file, name, person });
      // On success the shell shows the editor on the restored project.
      if (!outcome.ok) setProblem(outcome.error);
    } catch (error) {
      setProblem(String(error));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <form
      className="start-form fields"
      aria-label="Restore a backup"
      onSubmit={(event) => {
        event.preventDefault();
        if (why === undefined && busy === undefined) void restore();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && busy === undefined) onCancel();
      }}
    >
      <div className="field">
        <span className="field-label" id={`${id}-file`}>
          Backup
        </span>
        <span className="field-row">
          <output aria-labelledby={`${id}-file`}>
            {backup === undefined ? "None chosen" : fileName(backup.file)}
          </output>
          <button
            type="button"
            className="link-button"
            disabled={busy !== undefined}
            onClick={() => void choose(false)}
          >
            {backup === undefined ? "Choose…" : "Change…"}
          </button>
        </span>
        <span className="support">
          It becomes a new local project, with the model, its history and its CRS.
        </span>
      </div>
      <div className="field">
        <label htmlFor={`${id}-name`}>Project name</label>
        <input
          id={`${id}-name`}
          className="input"
          value={name}
          disabled={busy !== undefined}
          onChange={(e) => setName(e.target.value)}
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
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="editor-actions">
        <button
          type="submit"
          className="button primary"
          disabled={why !== undefined || busy !== undefined}
          aria-describedby={why === undefined ? undefined : `${id}-why`}
        >
          {busy === "restoring" ? "Restoring…" : "Restore and open"}
        </button>
        <button type="button" className="button" disabled={busy !== undefined} onClick={onCancel}>
          Cancel
        </button>
        {why !== undefined && busy === undefined && (
          <p className="support" id={`${id}-why`}>
            {why}
          </p>
        )}
        {busy === "restoring" && (
          <p className="support" role="status">
            Restoring the model and its history takes longer the larger the model is.
          </p>
        )}
      </div>
    </form>
  );
}

/** The last part of a path, on any system. */
const fileName = (path: string) =>
  path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
