/**
 * EPSq Desktop's start screen (roadmap R12): make a local project, connect to a 3DCityDB,
 * explore the Berlin Mitte example, restore a backup, or reopen a saved project. One model is
 * open at a time; the one open stays open until another one opens.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Brand } from "../Brand.tsx";
import {
  type DesktopBridge,
  type ProjectSummary,
  SETTINGS_URL,
  START_URL,
  type StartState,
} from "../desktop-types.ts";
import { Icon } from "../icons.tsx";
import { formatDate } from "../inspector-parts.tsx";
import { ConnectDatabase } from "./ConnectDatabase.tsx";
import { ExploreExample } from "./ExploreExample.tsx";
import { LocalServerSetup } from "./LocalServerSetup.tsx";
import { NewLocalProject } from "./NewLocalProject.tsx";
import { ProjectSettings } from "./ProjectSettings.tsx";
import { RemoveProject } from "./RemoveProject.tsx";
import { RestoreBackup } from "./RestoreBackup.tsx";

type Loaded =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly value: StartState }
  | { readonly status: "failed"; readonly error: string };

/** The start screen, on the shell's bridge. */
export function StartScreen(props: { readonly bridge: DesktopBridge }) {
  const { bridge } = props;
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });

  const load = useCallback(() => {
    // A reload after the setup keeps the screen as it is until the answer comes.
    setLoaded((previous) => (previous.status === "ready" ? previous : { status: "loading" }));
    bridge.start().then(
      (value) => setLoaded({ status: "ready", value }),
      (error: unknown) => setLoaded({ status: "failed", error: String(error) }),
    );
  }, [bridge]);
  useEffect(load, [load]);

  return (
    <main className="start">
      <header className="start-header">
        <Brand />
        <span className="muted">CityGML editor</span>
        <a className="button" href={SETTINGS_URL} target="_blank" rel="noreferrer">
          Settings…
        </a>
      </header>
      {loaded.status === "loading" && <p className="support">Reading your projects…</p>}
      {loaded.status === "failed" && (
        <div className="error-state" role="alert">
          <p>Your projects could not be read: {loaded.error}</p>
          <button type="button" className="button" onClick={load}>
            Try again
          </button>
        </div>
      )}
      {loaded.status === "ready" && (
        <>
          {loaded.value.open !== undefined && <OpenNow project={loaded.value.open} />}
          <WaysToStart bridge={bridge} state={loaded.value} onSetUp={load} />
          <Recent bridge={bridge} state={loaded.value} onChanged={load} />
        </>
      )}
    </main>
  );
}

/** The project open in the editor, and the way back to it. */
function OpenNow(props: { readonly project: ProjectSummary }) {
  return (
    <p className="start-open">
      <span>
        Open now: <strong>{props.project.name}</strong>
      </span>
      <a className="button" href={`epsq://${props.project.id}/`}>
        Back to the editor
      </a>
    </p>
  );
}

type Way = "local" | "connection" | "example" | "restore";

/** The ways to open a model, one card each; the form of the one chosen opens under them. */
function WaysToStart(props: {
  readonly bridge: DesktopBridge;
  readonly state: StartState;
  /** The local server has just been set up: read the state again. */
  readonly onSetUp: () => void;
}) {
  const { bridge, state } = props;
  const [chosen, setChosen] = useState<Way>();
  const onCancel = () => setChosen(undefined);
  const choice = (way: Way) => ({
    expanded: chosen === way,
    onClick: () => setChosen(chosen === way ? undefined : way),
  });
  const unavailable = state.local.state === "unavailable" ? `${state.local.reason}.` : undefined;

  return (
    <section className="start-section" aria-labelledby="start-new">
      <h1 id="start-new" className="start-title">
        Open a model
      </h1>
      <div className="start-actions">
        <StartAction
          icon="local-project"
          title="New local project"
          detail="A new model on this computer"
          unavailable={unavailable}
          {...choice("local")}
        />
        <StartAction
          icon="connection"
          title="Connect to a 3DCityDB"
          detail="A model in a database managed elsewhere"
          {...choice("connection")}
        />
        {state.example && (
          <StartAction
            icon="example"
            title="Explore Berlin Mitte"
            detail="A real model and a guide to learn EPSq"
            unavailable={unavailable}
            {...choice("example")}
          />
        )}
        <StartAction
          icon="restore-backup"
          title="Restore a backup"
          detail="A new project from a backup file"
          unavailable={unavailable}
          {...choice("restore")}
        />
      </div>
      {chosen === "connection" && <ConnectDatabase bridge={bridge} onCancel={onCancel} />}
      {chosen !== undefined && chosen !== "connection" && (
        <LocalForm {...props} way={chosen} onCancel={onCancel} />
      )}
    </section>
  );
}

/** The form that makes a local project, after the local server's setup when it is still to do. */
function LocalForm(props: {
  readonly way: Exclude<Way, "connection">;
  readonly bridge: DesktopBridge;
  readonly state: StartState;
  readonly onSetUp: () => void;
  readonly onCancel: () => void;
}) {
  const { bridge, state, onCancel } = props;
  if (state.local.state === "setup") {
    return (
      <LocalServerSetup
        bridge={bridge}
        platform={state.platform}
        onReady={props.onSetUp}
        onCancel={onCancel}
      />
    );
  }
  const form = { bridge, accountName: state.accountName, onCancel };
  switch (props.way) {
    case "local":
      return <NewLocalProject {...form} />;
    case "example":
      return <ExploreExample {...form} />;
    case "restore":
      return <RestoreBackup {...form} />;
  }
}

/** One way to start; a disabled one says why under it. */
function StartAction(props: {
  readonly icon: "local-project" | "connection" | "example" | "restore-backup";
  readonly title: string;
  readonly detail: string;
  readonly expanded: boolean;
  readonly unavailable?: string | undefined;
  readonly onClick: () => void;
}) {
  const why = `${props.icon}-unavailable`;
  return (
    <div className="start-action-cell">
      <button
        type="button"
        className="start-action"
        aria-expanded={props.expanded}
        disabled={props.unavailable !== undefined}
        aria-describedby={props.unavailable === undefined ? undefined : why}
        onClick={props.onClick}
      >
        <Icon name={props.icon} size={24} />
        <span>
          <strong>{props.title}</strong>
          <span className="support">{props.detail}</span>
        </span>
      </button>
      {props.unavailable !== undefined && (
        <p className="support" id={why}>
          {props.unavailable}
        </p>
      )}
    </div>
  );
}

/** What a row of the list opens under it. */
type Panel = "settings" | "remove";

/** Saved projects, the most recently opened first, each opened with one click. */
function Recent(props: {
  readonly bridge: DesktopBridge;
  readonly state: StartState;
  readonly onChanged: () => void;
}) {
  const [opening, setOpening] = useState<string>();
  // One panel at a time, under the row it is about.
  const [panel, setPanel] = useState<{ readonly id: string; readonly shows: Panel }>();
  const [problem, setProblem] = useState<{ readonly id: string; readonly error: string }>();
  const { projects, listProblem, open } = props.state;

  const panelOf = (id: string) => (panel?.id === id ? panel.shows : undefined);
  const toggle = (id: string, shows: Panel) =>
    setPanel(panelOf(id) === shows ? undefined : { id, shows });

  const openProject = async (id: string) => {
    setOpening(id);
    setProblem(undefined);
    const outcome = await props.bridge.open(id);
    // On success the shell shows the editor; this page goes with it.
    setOpening(undefined);
    if (!outcome.ok) setProblem({ id, error: outcome.error });
  };
  // File › Open Recent names a project in the address: it opens as if chosen here, once.
  const asked = useRef(new URLSearchParams(window.location.search).get("open"));
  // biome-ignore lint/correctness/useExhaustiveDependencies: run once, for the address it opened on.
  useEffect(() => {
    const id = asked.current;
    asked.current = null;
    if (id === null) return;
    window.history.replaceState(null, "", START_URL);
    void openProject(id);
  }, []);
  // A project no longer saved has no row to say so beside.
  const unlisted = problem !== undefined && !projects.some((p) => p.id === problem.id);

  return (
    <section className="start-section" aria-labelledby="start-recent">
      <h2 id="start-recent" className="start-subtitle">
        Recent
      </h2>
      {(listProblem !== undefined || unlisted) && (
        <p className="import-problem" role="alert">
          {listProblem ?? problem?.error}
        </p>
      )}
      {projects.length === 0 && listProblem === undefined && (
        <p className="empty">No projects yet. The model you open first will be listed here.</p>
      )}
      <ul className="start-projects">
        {projects.map((p) => (
          <li key={p.id} className="start-project" aria-busy={opening === p.id}>
            <Icon name={p.kind === "local" ? "local-project" : "connection"} />
            <span className="start-project-text">
              <strong>{p.name}</strong>
              <span className="support">
                {p.where} · approvals by {p.person}
                {p.lastOpened === undefined ? "" : ` · opened ${formatDate(p.lastOpened)}`}
              </span>
              {problem?.id === p.id && (
                <span className="import-problem" role="alert">
                  {problem.error}
                </span>
              )}
            </span>
            {open?.id === p.id ? (
              <a className="button" href={`epsq://${p.id}/`}>
                Back to it
              </a>
            ) : (
              <button
                type="button"
                className="button"
                disabled={opening !== undefined}
                onClick={() => void openProject(p.id)}
              >
                {opening === p.id ? "Opening…" : "Open"}
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label={`Settings of ${p.name}`}
              aria-expanded={panelOf(p.id) === "settings"}
              title="Settings"
              onClick={() => toggle(p.id, "settings")}
            >
              <Icon name="settings" />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove ${p.name}`}
              aria-expanded={panelOf(p.id) === "remove"}
              title={
                open?.id === p.id
                  ? "It is open now: open another project first, or restart EPSq"
                  : p.kind === "local"
                    ? "Delete…"
                    : "Remove from the list…"
              }
              disabled={open?.id === p.id || opening !== undefined}
              onClick={() => toggle(p.id, "remove")}
            >
              <Icon name="remove" />
            </button>
            {panelOf(p.id) === "remove" && (
              <RemoveProject
                bridge={props.bridge}
                project={p}
                onRemoved={() => {
                  setPanel(undefined);
                  props.onChanged();
                }}
                onClose={() => setPanel(undefined)}
              />
            )}
            {panelOf(p.id) === "settings" && (
              <ProjectSettings
                bridge={props.bridge}
                project={p}
                isOpen={open?.id === p.id}
                onChanged={props.onChanged}
                onClose={() => setPanel(undefined)}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
