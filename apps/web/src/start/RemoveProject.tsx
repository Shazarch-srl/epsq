/**
 * Removing a saved project from the start screen's list, confirmed under its row. A local
 * project's database goes with it, so the question says so and names the way to keep it; a
 * connection leaves its database as it is.
 */
import { useState } from "react";
import type { DesktopBridge, ProjectSummary } from "../desktop-types.ts";

/** The question before `project` is removed; `onRemoved` once it is. */
export function RemoveProject(props: {
  readonly bridge: DesktopBridge;
  readonly project: ProjectSummary;
  readonly onRemoved: () => void;
  readonly onClose: () => void;
}) {
  const { bridge, project } = props;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const local = project.kind === "local";

  const remove = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const outcome = await bridge.removeProject(project.id);
      if (outcome.ok) props.onRemoved();
      else setProblem(outcome.error);
    } catch (error) {
      setProblem(String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset
      className="start-form start-project-panel fields"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) props.onClose();
      }}
    >
      <legend className="visually-hidden">Remove {project.name}</legend>
      <p>
        {local
          ? `Delete ${project.name}, its model and its history from this computer? This cannot be undone.`
          : `Remove ${project.name} from the list, with its saved password? Its database is not touched.`}
      </p>
      {local && (
        <p className="support">
          To keep a copy, back it up first: Settings beside its name, then Back up…
        </p>
      )}
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="editor-actions">
        <button
          type="button"
          className="button danger"
          disabled={busy}
          onClick={() => void remove()}
        >
          {local ? (busy ? "Deleting…" : "Delete project") : busy ? "Removing…" : "Remove"}
        </button>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={props.onClose}
          // biome-ignore lint/a11y/noAutofocus: the question opens by request, on its safe answer.
          autoFocus
        >
          Cancel
        </button>
      </div>
    </fieldset>
  );
}
