/**
 * EPSq Desktop's start screen (roadmap R12): make a local project, connect to a 3DCityDB,
 * explore the Berlin Mitte example, or reopen a saved project. One model is open at a time; the one open stays open until another one
 * opens.
 */
import { useCallback, useEffect, useState } from "react";
import { Brand } from "../Brand.tsx";
import type { DesktopBridge, ProjectSummary, StartState } from "../desktop-types.ts";
import { Icon } from "../icons.tsx";
import { formatDate } from "../inspector-parts.tsx";
import { ConnectDatabase } from "./ConnectDatabase.tsx";
import { ExploreExample } from "./ExploreExample.tsx";
import { LocalServerSetup } from "./LocalServerSetup.tsx";
import { NewLocalProject } from "./NewLocalProject.tsx";
import { ProjectSettings } from "./ProjectSettings.tsx";
import { RestoreBackup } from "./RestoreBackup.tsx";

type Loaded =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly value: StartState }
  | { readonly status: "failed"; readonly error: string };

/** The start screen, on the shell's bridge. */
export function StartScreen(props: { readonly bridge: DesktopBridge }) {
  const { bridge } = props;
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [form, setForm] = useState<"local" | "connection" | "example" | "restore">();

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
          <section className="start-section" aria-labelledby="start-new">
            <h1 id="start-new" className="start-title">
              Open a model
            </h1>
            <div className="start-actions">
              <StartAction
                icon="local-project"
                title="New local project"
                detail="A new model on this computer"
                expanded={form === "local"}
                unavailable={unavailableLocally(loaded.value)}
                onClick={() => setForm(form === "local" ? undefined : "local")}
              />
              <StartAction
                icon="connection"
                title="Connect to a 3DCityDB"
                detail="A model in a database managed elsewhere"
                expanded={form === "connection"}
                onClick={() => setForm(form === "connection" ? undefined : "connection")}
              />
              {loaded.value.example && (
                <StartAction
                  icon="example"
                  title="Explore Berlin Mitte"
                  detail="A real model and a guide to learn EPSq"
                  expanded={form === "example"}
                  unavailable={unavailableLocally(loaded.value)}
                  onClick={() => setForm(form === "example" ? undefined : "example")}
                />
              )}
            </div>
            {loaded.value.local.state !== "unavailable" && (
              <p className="start-more">
                <button
                  type="button"
                  className="link-button"
                  aria-expanded={form === "restore"}
                  onClick={() => setForm(form === "restore" ? undefined : "restore")}
                >
                  <Icon name="restore-backup" size={16} /> Restore a backup…
                </button>
              </p>
            )}
            {form !== undefined &&
              form !== "connection" &&
              loaded.value.local.state === "setup" && (
                <LocalServerSetup
                  bridge={bridge}
                  platform={loaded.value.platform}
                  onReady={load}
                  onCancel={() => setForm(undefined)}
                />
              )}
            {form === "local" && loaded.value.local.state === "ready" && (
              <NewLocalProject
                bridge={bridge}
                accountName={loaded.value.accountName}
                onCancel={() => setForm(undefined)}
              />
            )}
            {form === "example" && loaded.value.local.state === "ready" && (
              <ExploreExample
                bridge={bridge}
                accountName={loaded.value.accountName}
                onCancel={() => setForm(undefined)}
              />
            )}
            {form === "restore" && loaded.value.local.state === "ready" && (
              <RestoreBackup
                bridge={bridge}
                accountName={loaded.value.accountName}
                onCancel={() => setForm(undefined)}
              />
            )}
            {form === "connection" && (
              <ConnectDatabase bridge={bridge} onCancel={() => setForm(undefined)} />
            )}
          </section>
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

/** Why no local project can be made now, if none can. */
const unavailableLocally = ({ local }: StartState) =>
  local.state === "unavailable" ? `${local.reason}.` : undefined;

/** One of the ways to start; a disabled one says why beside it. */
function StartAction(props: {
  readonly icon: "local-project" | "connection" | "example";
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

/** Saved projects, the most recently opened first, each opened with one click. */
function Recent(props: {
  readonly bridge: DesktopBridge;
  readonly state: StartState;
  readonly onChanged: () => void;
}) {
  const [opening, setOpening] = useState<string>();
  const [settings, setSettings] = useState<string>();
  const [problem, setProblem] = useState<{ readonly id: string; readonly error: string }>();
  const { projects, listProblem, open } = props.state;

  const openProject = async (id: string) => {
    setOpening(id);
    setProblem(undefined);
    const outcome = await props.bridge.open(id);
    // On success the shell shows the editor; this page goes with it.
    setOpening(undefined);
    if (!outcome.ok) setProblem({ id, error: outcome.error });
  };

  return (
    <section className="start-section" aria-labelledby="start-recent">
      <h2 id="start-recent" className="start-subtitle">
        Recent
      </h2>
      {listProblem !== undefined && (
        <p className="import-problem" role="alert">
          {listProblem}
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
              aria-expanded={settings === p.id}
              title="Settings"
              onClick={() => setSettings(settings === p.id ? undefined : p.id)}
            >
              <Icon name="settings" />
            </button>
            {settings === p.id && (
              <ProjectSettings
                bridge={props.bridge}
                project={p}
                isOpen={open?.id === p.id}
                onChanged={props.onChanged}
                onClose={() => setSettings(undefined)}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
