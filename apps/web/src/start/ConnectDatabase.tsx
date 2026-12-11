/**
 * Connect to a 3DCityDB (roadmap R12): where the database is, how to log in, and the name
 * approvals record (ADR-0031). The connection is checked, only reading, before it is saved
 * and opened.
 */
import { useId, useState } from "react";
import type { ConnectionInput, ConnectionReport, DesktopBridge } from "../desktop-types.ts";
import { Icon } from "../icons.tsx";

const EMPTY: ConnectionInput = {
  name: "",
  host: "",
  port: 5432,
  database: "",
  user: "",
  password: "",
  person: "",
};

/** The form; `Save and open` is offered once a check of exactly these values succeeds. */
export function ConnectDatabase(props: {
  readonly bridge: DesktopBridge;
  readonly onCancel: () => void;
}) {
  const id = useId();
  const [input, setInput] = useState<ConnectionInput>(EMPTY);
  const [busy, setBusy] = useState<"checking" | "opening">();
  const [checked, setChecked] = useState<{
    readonly input: ConnectionInput;
    readonly report: ConnectionReport;
  }>();
  const [problem, setProblem] = useState<string>();

  const set = (key: keyof ConnectionInput) => (value: string) =>
    setInput({ ...input, [key]: key === "port" ? Number(value) : value });
  const current = checked?.input === input ? checked.report : undefined;
  const openable = current?.state === "ready" || current?.state === "read-only";

  const check = async () => {
    setBusy("checking");
    setProblem(undefined);
    const report = await props.bridge.checkConnection(input);
    setChecked({ input, report });
    setBusy(undefined);
  };
  const open = async () => {
    setBusy("opening");
    setProblem(undefined);
    const outcome = await props.bridge.saveConnection(input);
    // On success the shell shows the editor on the database.
    setBusy(undefined);
    if (!outcome.ok) setProblem(outcome.error);
  };

  const field = (key: keyof ConnectionInput, label: string, type = "text") => (
    <div className="field">
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <input
        id={`${id}-${key}`}
        className="input"
        type={type}
        value={String(input[key])}
        disabled={busy !== undefined}
        autoComplete={type === "password" ? "current-password" : "off"}
        onChange={(e) => set(key)(e.target.value)}
      />
    </div>
  );

  return (
    <form
      className="start-form fields"
      aria-label="Connect to a 3DCityDB"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy !== undefined) return;
        void (openable ? open() : check());
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && busy === undefined) props.onCancel();
      }}
    >
      {field("name", "Connection name")}
      <div className="start-form-row">
        {field("host", "Host")}
        {field("port", "Port", "number")}
      </div>
      {field("database", "Database")}
      <div className="start-form-row">
        {field("user", "User")}
        {field("password", "Password", "password")}
      </div>
      {field("person", "Approvals are recorded as")}
      <p className="support">
        The database's grants decide what you may do. A host other than this computer is reached
        only over TLS, with a certificate that matches its name.
      </p>
      {current !== undefined && <Report report={current} />}
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="editor-actions">
        {openable ? (
          <button type="submit" className="button primary" disabled={busy !== undefined}>
            {busy === "opening" ? "Opening…" : "Save and open"}
          </button>
        ) : (
          <button type="submit" className="button primary" disabled={busy !== undefined}>
            {busy === "checking" ? "Checking…" : "Check the connection"}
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
      </div>
    </form>
  );
}

/** What the check found, in words, with an icon as well as colour. */
function Report(props: { readonly report: ConnectionReport }) {
  const { report } = props;
  if (!("role" in report)) {
    return (
      <p className="start-report severity-error" role="alert">
        <Icon name="error" />
        <span>
          {report.state === "unavailable"
            ? "The database cannot be reached: "
            : "EPSq cannot open this database: "}
          {report.reason}.
        </span>
      </p>
    );
  }
  const facts = [
    `3DCityDB ${report.citydb}`,
    `EPSG:${report.srid}`,
    `role ${report.role}`,
    report.ledger ? "EPSq ledger present" : "no EPSq ledger",
    report.encrypted ? "TLS" : "not encrypted",
  ].join(" · ");
  return (
    <div
      className={`start-report ${report.state === "ready" ? "" : "severity-warning"}`}
      role="status"
    >
      <Icon name={report.state === "ready" ? "check" : "warning"} />
      <span>
        {report.state === "ready"
          ? "Ready for editing."
          : `Opens read-only: ${report.reason ?? "this role may not edit"}.`}
        <span className="support">{facts}</span>
      </span>
    </div>
  );
}
