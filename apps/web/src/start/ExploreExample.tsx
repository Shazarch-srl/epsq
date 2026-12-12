/**
 * Explore Berlin Mitte (ADR-0033): what the example holds, and the name approvals record. The
 * shell makes it a local project and opens the editor on it.
 */
import { useId, useState } from "react";
import type { DesktopBridge } from "../desktop-types.ts";

/** The form that makes the example. */
export function ExploreExample(props: {
  readonly bridge: DesktopBridge;
  /** The computer account's name: whose approvals the example records, until changed. */
  readonly accountName: string;
  readonly onCancel: () => void;
}) {
  const id = useId();
  const [person, setPerson] = useState(props.accountName);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const why = person.trim() === "" ? "Give the name approvals record." : undefined;

  const create = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const outcome = await props.bridge.createExample({ person });
      // On success the shell shows the editor on the example.
      if (!outcome.ok) setProblem(outcome.error);
    } catch (error) {
      setProblem(String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="start-form fields"
      aria-label="Explore Berlin Mitte"
      onSubmit={(event) => {
        event.preventDefault();
        if (why === undefined && !busy) void create();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) props.onCancel();
      }}
    >
      <p>
        One square kilometre of Berlin: the city's{" "}
        <a
          href="https://daten.berlin.de/datensaetze/3d-gebaudemodelle-im-level-of-detail-2-lod-2-3c7c49af"
          target="_blank"
          rel="noreferrer"
        >
          official LoD 2 buildings
        </a>{" "}
        on its terrain, with orthophotos and two cadastral footprints for drawing new buildings. A
        step-by-step guide takes about an hour and covers the daily work of keeping a model current.
      </p>
      <p className="support">
        It becomes a local project of its own: change anything, and make it again to start over. The
        names of Berlin's codes are downloaded now and the orthophotos as you look at them, so it is
        best made online.
      </p>
      <div className="field">
        <label htmlFor={`${id}-person`}>Approvals are recorded as</label>
        <input
          id={`${id}-person`}
          className="input"
          value={person}
          disabled={busy}
          onChange={(e) => setPerson(e.target.value)}
          // biome-ignore lint/a11y/noAutofocus: the form opens on its first field, by request.
          autoFocus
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
          disabled={why !== undefined || busy}
          aria-describedby={why === undefined ? undefined : `${id}-why`}
        >
          {busy ? "Making the example…" : "Create and open"}
        </button>
        <button type="button" className="button" disabled={busy} onClick={props.onCancel}>
          Cancel
        </button>
        {why !== undefined && (
          <p className="support" id={`${id}-why`}>
            {why}
          </p>
        )}
        {busy && (
          <p className="support" role="status">
            Setting up the database and loading the model takes a few seconds.
          </p>
        )}
      </div>
    </form>
  );
}
