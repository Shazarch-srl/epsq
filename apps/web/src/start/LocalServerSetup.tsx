/**
 * The guided setup of the local server (ADR-0030), shown before the first local project: EPSq
 * looks for PostgreSQL with PostGIS on this computer and, when something is missing, says
 * what to do for this system, then checks again when the person comes back.
 */
import { type ReactNode, useCallback, useEffect, useId, useState } from "react";
import type {
  DesktopBridge,
  InstallKind,
  LocalServerInput,
  LocalServerReport,
  Platform,
} from "../desktop-types.ts";
import { Icon } from "../icons.tsx";

const DEFAULT_PORT = 5432;

/** The setup; `onReady` once the server is kept for local projects. */
export function LocalServerSetup(props: {
  readonly bridge: DesktopBridge;
  readonly platform: Platform;
  readonly onReady: () => void;
  readonly onCancel: () => void;
}) {
  const { bridge } = props;
  const id = useId();
  const [port, setPort] = useState(DEFAULT_PORT);
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [report, setReport] = useState<LocalServerReport>();
  const [busy, setBusy] = useState<"checking" | "keeping">();
  const [problem, setProblem] = useState<string>();

  const input: LocalServerInput = {
    port,
    ...(user.trim() === "" ? {} : { user: user.trim() }),
    ...(password === "" ? {} : { password }),
  };
  const check = useCallback(
    async (next: LocalServerInput) => {
      setBusy("checking");
      setProblem(undefined);
      try {
        setReport(await bridge.checkLocalServer(next));
      } catch (error) {
        setProblem(String(error));
      } finally {
        setBusy(undefined);
      }
    },
    [bridge],
  );
  const keep = async () => {
    setBusy("keeping");
    setProblem(undefined);
    try {
      const outcome = await bridge.keepLocalServer(input);
      if (outcome.ok) props.onReady();
      else setProblem(outcome.error);
    } catch (error) {
      setProblem(String(error));
    } finally {
      setBusy(undefined);
    }
  };

  /** What was found is about another server once the person names one. */
  const forgetReport = () => {
    setReport(undefined);
    setProblem(undefined);
  };

  // The first look, with the usual port and accounts.
  useEffect(() => {
    void check({ port: DEFAULT_PORT });
  }, [check]);

  // Coming back from an installer is the moment to look again.
  const waiting = report !== undefined && report.state !== "ready" && busy === undefined;
  useEffect(() => {
    if (!waiting || report?.state === "needs-password") return;
    const again = () => void check(input);
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  });

  return (
    <form
      className="start-form fields"
      aria-label="Set up the local server"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy !== undefined) return;
        void (report?.state === "ready" ? keep() : check(input));
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && busy === undefined) props.onCancel();
      }}
    >
      <h2 className="start-subtitle">Set up the database for local projects</h2>
      <p className="support">
        Local projects are kept in PostgreSQL with PostGIS on this computer. EPSq looks for it,
        checks it and says what to do if something is missing. You do this once.
      </p>
      {report === undefined && busy === "checking" && (
        <p className="support" role="status">
          Looking for PostgreSQL on this computer…
        </p>
      )}
      {report !== undefined && (
        <Finding report={report} platform={props.platform}>
          {report.state === "needs-password" && (
            <div className="field">
              <label htmlFor={`${id}-password`}>Password of {report.user}</label>
              <input
                id={`${id}-password`}
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                disabled={busy !== undefined}
                onChange={(e) => setPassword(e.target.value)}
                // biome-ignore lint/a11y/noAutofocus: the password is the one thing asked here.
                autoFocus
              />
            </div>
          )}
        </Finding>
      )}
      {busy !== undefined && props.platform === "darwin" && (
        <p className="support" role="status">
          If Postgres.app asks whether EPSq may connect, allow it.
        </p>
      )}
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
      <details className="start-details">
        <summary>Another PostgreSQL on this computer</summary>
        <div className="start-form-row">
          <div className="field">
            <label htmlFor={`${id}-user`}>User</label>
            <input
              id={`${id}-user`}
              className="input"
              placeholder="The installer's account"
              value={user}
              disabled={busy !== undefined}
              onChange={(e) => {
                setUser(e.target.value);
                forgetReport();
              }}
            />
          </div>
          <div className="field">
            <label htmlFor={`${id}-port`}>Port</label>
            <input
              id={`${id}-port`}
              className="input"
              type="number"
              value={port}
              disabled={busy !== undefined}
              onChange={(e) => {
                setPort(Number(e.target.value));
                forgetReport();
              }}
            />
          </div>
        </div>
      </details>
      <div className="editor-actions">
        {report?.state === "ready" ? (
          <button type="submit" className="button primary" disabled={busy !== undefined}>
            {busy === "keeping" ? "Preparing…" : "Use it for local projects"}
          </button>
        ) : (
          <button type="submit" className="button primary" disabled={busy !== undefined}>
            {busy === "checking" ? "Checking…" : "Check again"}
          </button>
        )}
        <button
          type="button"
          className="button"
          disabled={busy !== undefined}
          onClick={props.onCancel}
        >
          Cancel
        </button>
        {waiting && report.state !== "needs-password" && (
          <p className="support">EPSq checks again when you come back to it.</p>
        )}
      </div>
    </form>
  );
}

/** What the setup found, with what to do next for this system. */
function Finding(props: {
  readonly report: LocalServerReport;
  readonly platform: Platform;
  readonly children?: ReactNode;
}) {
  const { report, platform } = props;
  if (report.state === "ready") {
    return (
      <div className="start-report" role="status">
        <Icon name="check" />
        <span>
          PostgreSQL {report.version} with PostGIS {report.postgis} is ready, signed in as{" "}
          {report.user}.
          <span className="support">
            EPSq makes one small database, epsq_catalog, to look up coordinate systems, and keeps
            any password in the system keychain.
          </span>
        </span>
      </div>
    );
  }
  const { title, steps } = guidance(report, platform);
  return (
    <div
      className={`start-report ${report.state === "unsuitable" ? "severity-error" : "severity-warning"}`}
      role="status"
    >
      <Icon name={report.state === "unsuitable" ? "error" : "warning"} />
      <span>
        {title}
        {steps.length > 0 && <ol className="start-steps">{steps}</ol>}
        {props.children}
      </span>
    </div>
  );
}

/** An installer's page, opened in the person's browser. */
function Download(props: { readonly href: string; readonly children: ReactNode }) {
  return (
    <a href={props.href} target="_blank" rel="noreferrer">
      {props.children}
      <Icon name="external" size={14} />
    </a>
  );
}

const POSTGRES_APP = "https://postgresapp.com/downloads.html";
const EDB = "https://www.enterprisedb.com/downloads/postgres-postgresql-downloads";
const POSTGIS_WINDOWS = "https://postgis.net/documentation/getting_started/install_windows/";
const LINUX = "https://www.postgresql.org/download/linux/";
const BACK = <li key="back">Come back to EPSq: it checks again by itself.</li>;

/** The finding in a sentence, and the steps that fix it on `platform`. */
function guidance(
  report: Exclude<LocalServerReport, { state: "ready" }>,
  platform: Platform,
): { readonly title: string; readonly steps: ReactNode[] } {
  switch (report.state) {
    case "not-installed":
      return { title: "PostgreSQL is not installed on this computer.", steps: install(platform) };
    case "not-running":
      return {
        title: "PostgreSQL is installed but not running.",
        steps: [start(report.install, report.psql)],
      };
    case "needs-password":
      return {
        title: report.wrong
          ? `PostgreSQL did not accept that password for ${report.user}.`
          : `PostgreSQL is running and asks for the password of ${report.user}.`,
        steps:
          platform === "win32"
            ? [<li key="pw">It is the password you chose when installing PostgreSQL.</li>]
            : [],
      };
    case "unsuitable":
      return {
        title: `${report.reason}.`,
        steps: report.missing === undefined ? [] : [missing(report.missing, platform), BACK],
      };
  }
}

function install(platform: Platform): ReactNode[] {
  if (platform === "darwin") {
    return [
      <li key="get">
        Download <Download href={POSTGRES_APP}>Postgres.app</Download>, the one with the latest
        PostgreSQL.
      </li>,
      <li key="move">Move it to Applications and open it.</li>,
      <li key="init">Click Initialize. Postgres.app includes PostGIS.</li>,
      <li key="allow">If it asks whether EPSq may connect, allow it.</li>,
      BACK,
    ];
  }
  if (platform === "win32") {
    return [
      <li key="get">
        Download <Download href={EDB}>PostgreSQL for Windows</Download> and run the installer: it
        asks for administrator rights.
      </li>,
      <li key="port">
        Keep port 5432 and choose a password for the postgres user: EPSq asks for it next.
      </li>,
      <li key="postgis">
        At the end, let Stack Builder open and install{" "}
        <Download href={POSTGIS_WINDOWS}>PostGIS</Download> from Spatial Extensions.
      </li>,
      BACK,
    ];
  }
  return [
    <li key="get">
      Install <Download href={LINUX}>PostgreSQL</Download> 15 or later and PostGIS 3.3 or later from
      your distribution's packages, and start the server.
    </li>,
    BACK,
  ];
}

/** How to start the server `install` put on this computer, `psql` being its client. */
function start(install: InstallKind, psql: string): ReactNode {
  switch (install) {
    case "postgres-app":
      return (
        <li key="start">
          Open Postgres.app and click Initialize, or Start if it has a server already.
        </li>
      );
    case "edb":
      return (
        <li key="start">Restart the computer, or start the postgresql service from Services.</li>
      );
    case "homebrew":
      return (
        <li key="start">
          Start it with{" "}
          <code>
            brew services start {/opt\/(postgresql@\d+)\//.exec(psql)?.[1] ?? "postgresql"}
          </code>
          , or ask whoever installed it.
        </li>
      );
    default:
      return <li key="start">Start the PostgreSQL service, or ask whoever installed it.</li>;
  }
}

function missing(what: "postgis" | "psql", platform: Platform): ReactNode {
  if (what === "psql") {
    return (
      <li key="psql">
        Install PostgreSQL's command-line tools: Postgres.app and the EDB installer include them.
      </li>
    );
  }
  return platform === "win32" ? (
    <li key="postgis">
      Open Stack Builder from the Start menu, choose this PostgreSQL and install{" "}
      <Download href={POSTGIS_WINDOWS}>PostGIS</Download> from Spatial Extensions.
    </li>
  ) : (
    <li key="postgis">
      Install PostGIS for this PostgreSQL. Postgres.app includes it: using it instead is the
      simplest way.
    </li>
  );
}
