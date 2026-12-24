/**
 * New local project (roadmap R12): a name, the model's projected CRS, found by EPSG code or
 * name, and the name approvals record. The shell prepares the database and opens it.
 */
import { err, type Result } from "@epsq/core";
import { useEffect, useId, useState } from "react";
import type { CrsChoice, DesktopBridge } from "../desktop-types.ts";

/** How many CRSs the search shows; a longer list is narrowed by typing. */
const SHOWN = 8;

/** The new local project form. */
export function NewLocalProject(props: {
  readonly bridge: DesktopBridge;
  /** The computer account's name: whose approvals a local project records, until changed. */
  readonly accountName: string;
  readonly onCancel: () => void;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Result<readonly CrsChoice[], string>>();
  const [crs, setCrs] = useState<CrsChoice>();
  const [person, setPerson] = useState(props.accountName);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  // Search as the person types, after a pause; an answer to an older query is dropped.
  useEffect(() => {
    if (query.trim() === "") {
      setFound(undefined);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      props.bridge.searchCrs(query).then(
        (answer) => {
          if (current) setFound(answer);
        },
        (error: unknown) => {
          if (current) setFound(err(String(error)));
        },
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, props.bridge]);

  const why =
    name.trim() === ""
      ? "Name the project."
      : crs === undefined
        ? "Choose the CRS of the model."
        : person.trim() === ""
          ? "Give the name approvals record."
          : undefined;

  const create = async () => {
    if (crs === undefined) return;
    setBusy(true);
    setProblem(undefined);
    const outcome = await props.bridge.createLocalProject({ name, srid: crs.srid, person });
    // On success the shell shows the editor on the new project.
    setBusy(false);
    if (!outcome.ok) setProblem(outcome.error);
  };

  return (
    <form
      className="start-form fields"
      aria-label="New local project"
      onSubmit={(event) => {
        event.preventDefault();
        if (why === undefined && !busy) void create();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) props.onCancel();
      }}
    >
      <div className="field">
        <label htmlFor={`${id}-name`}>Project name</label>
        <input
          id={`${id}-name`}
          className="input"
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          // biome-ignore lint/a11y/noAutofocus: the form opens on its first field, by request.
          autoFocus
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-crs`}>CRS of the model</label>
        {crs === undefined ? (
          <>
            <input
              id={`${id}-crs`}
              className="input"
              type="search"
              placeholder="EPSG code or name, e.g. 25833 or UTM 33N"
              value={query}
              disabled={busy}
              onChange={(e) => setQuery(e.target.value)}
              aria-describedby={`${id}-crs-help`}
            />
            <span className="support" id={`${id}-crs-help`}>
              A projected CRS: EPSq measures shapes in metres. It cannot change once the project is
              made.
            </span>
            {found?.ok === false && (
              <span className="import-problem" role="alert">
                {found.error}
              </span>
            )}
            {found?.ok && found.value.length === 0 && (
              <span className="support">No projected CRS matches “{query.trim()}”.</span>
            )}
            {found?.ok && found.value.length > 0 && (
              <ul className="start-choices" aria-label="Matching CRSs">
                {found.value.slice(0, SHOWN).map((c) => (
                  <li key={c.srid}>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setCrs(c)}
                    >{`EPSG:${c.srid} · ${c.name}`}</button>
                  </li>
                ))}
                {found.value.length > SHOWN && (
                  <li className="support">More match: type more of the code or name.</li>
                )}
              </ul>
            )}
          </>
        ) : (
          <span className="field-row">
            <output id={`${id}-crs`}>{`EPSG:${crs.srid} · ${crs.name}`}</output>
            <button
              type="button"
              className="link-button"
              disabled={busy}
              onClick={() => setCrs(undefined)}
            >
              Change
            </button>
          </span>
        )}
      </div>
      <div className="field">
        <label htmlFor={`${id}-person`}>Approvals are recorded as</label>
        <input
          id={`${id}-person`}
          className="input"
          value={person}
          disabled={busy}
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
          disabled={why !== undefined || busy}
          aria-describedby={why === undefined ? undefined : `${id}-why`}
        >
          {busy ? "Preparing the database…" : "Create and open"}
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
            Setting up PostGIS, 3DCityDB and the EPSq ledger takes a few seconds.
          </p>
        )}
      </div>
    </form>
  );
}
