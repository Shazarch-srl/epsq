import type { FeatureVersionRecord, Source, SourceKind } from "@gromatica/core";
import { useState } from "react";
import { useResource } from "./api.ts";
import type { StoredFinding } from "./api-types.ts";
import { BulkEdit, type MissingPreset } from "./BulkEdit.tsx";
import { Completeness } from "./Completeness.tsx";
import { useEditing } from "./editing.tsx";
import { findingLabel } from "./findings.tsx";
import { PanelHelp, Term } from "./help.tsx";
import { FoldButton } from "./layout.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

type Tab = "findings" | "history" | "sources" | "completeness" | "bulk";
const TABS: readonly { readonly id: Tab; readonly label: string }[] = [
  { id: "findings", label: "Findings" },
  { id: "history", label: "History" },
  { id: "sources", label: "Sources" },
  { id: "completeness", label: "Completeness" },
  { id: "bulk", label: "Bulk edit" },
];

/**
 * Findings of the open change set, history of the selected feature, evidence, how complete
 * the model is, and bulk edits.
 */
export function BottomPanel(props: {
  /** Objectid of the selected feature, if any. */
  readonly objectid: string | undefined;
  readonly onSelect: (id: number) => void;
  readonly onSelectObject: (objectid: string) => void;
  /** Unfolded; folded, only the tabs show, and choosing one unfolds the panel. */
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const [tab, setTab] = useState<Tab>("findings");
  // What "Fill in the missing" asked the bulk edit to start from.
  const [missing, setMissing] = useState<MissingPreset>();
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Bottom panel">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={props.open && tab === t.id}
            aria-controls={`tabpanel-${t.id}`}
            className="tab"
            onClick={() => {
              setTab(t.id);
              setMissing(undefined);
              if (!props.open) props.onToggle();
            }}
          >
            {t.label}
          </button>
        ))}
        <PanelHelp topic="bottom" name="findings, history and sources" />
        <FoldButton
          panel="bottom"
          name="the bottom panel"
          open={props.open}
          onToggle={props.onToggle}
        />
      </div>
      {props.open && (
        <div role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === "findings" && <Findings onSelectObject={props.onSelectObject} />}
          {tab === "history" && <History objectid={props.objectid} onSelect={props.onSelect} />}
          {tab === "sources" && <Sources />}
          {tab === "completeness" && (
            <Completeness
              onFillIn={(preset) => {
                setMissing(preset);
                setTab("bulk");
              }}
            />
          )}
          {tab === "bulk" && (
            <BulkEdit
              key={missing === undefined ? "" : `${missing.className} ${missing.property}`}
              {...(missing === undefined ? {} : { missing })}
            />
          )}
        </div>
      )}
    </>
  );
}

function Findings(props: { readonly onSelectObject: (objectid: string) => void }) {
  const { open } = useEditing();
  if (open === undefined) {
    return (
      <p className="empty">
        Open a <Term topic="change-set">change set</Term>: its edits are checked when you validate
        it, and what the checks notice is listed here as <Term topic="finding">findings</Term>.
      </p>
    );
  }
  if (open.findings.length === 0) {
    return (
      <p className="empty">
        {open.changeSet.status === "draft"
          ? "No findings yet. Validate the change set to check its edits."
          : "No findings."}
      </p>
    );
  }
  return (
    <ul className="finding-list">
      {open.findings.map((f) => (
        <Finding key={f.id} finding={f} onSelectObject={props.onSelectObject} />
      ))}
    </ul>
  );
}

function Finding(props: {
  readonly finding: StoredFinding;
  readonly onSelectObject: (objectid: string) => void;
}) {
  const { finding } = props;
  const editing = useEditing();
  const [waiving, setWaiving] = useState(false);
  const [reason, setReason] = useState("");
  const canWaive = finding.status === "open" && finding.waivable && editing.canEdit;

  return (
    <li className={`finding severity-${finding.severity} finding-${finding.status}`}>
      <span className="finding-severity">{findingLabel(finding)}</span>
      <span className="finding-message">{finding.message}</span>
      {finding.objectid !== undefined && (
        <button
          type="button"
          className="link-button"
          onClick={() => finding.objectid && props.onSelectObject(finding.objectid)}
        >
          {finding.objectid}
        </button>
      )}
      <code className="muted">{finding.ruleId}</code>
      {finding.status === "waived" && (
        <span className="muted">Accepted: {finding.waiverReason}</span>
      )}
      {canWaive &&
        (waiving ? (
          <form
            className="inline-form"
            onSubmit={async (event) => {
              event.preventDefault();
              if (await editing.waive(finding.id, reason)) setWaiving(false);
            }}
          >
            <input
              className="input"
              aria-label="Why is this finding acceptable?"
              placeholder="Why is this acceptable?"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.preventDefault();
                setWaiving(false);
              }}
              required
              // biome-ignore lint/a11y/noAutofocus: the reason is what the person asked to give.
              autoFocus
            />
            <button type="submit" className="button" disabled={editing.busy}>
              Accept
            </button>
            <button type="button" className="button" onClick={() => setWaiving(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" className="link-button" onClick={() => setWaiving(true)}>
            Accept with a reason…
          </button>
        ))}
    </li>
  );
}

function History(props: {
  readonly objectid: string | undefined;
  readonly onSelect: (id: number) => void;
}) {
  const { dataVersion } = useEditing();
  const versions = useResource<FeatureVersionRecord[]>(
    props.objectid === undefined ? null : `/history?objectid=${encodeURIComponent(props.objectid)}`,
    dataVersion,
  );
  if (props.objectid === undefined) {
    return (
      <p className="empty">
        Select a feature to see its <Term topic="version">versions</Term>.
      </p>
    );
  }
  if (versions === undefined || versions.status === "loading") return <Skeleton lines={3} />;
  if (versions.status === "error") {
    return <ErrorState what="the history" message={versions.message} retry={versions.retry} />;
  }
  const edited = versions.data.some((v) => v.changeSet !== undefined);
  return (
    <>
      <ol className="history">
        {versions.data.map((v) => (
          <li key={v.id}>
            <button type="button" className="link-button" onClick={() => props.onSelect(v.id)}>
              {v.terminationDate === undefined ? "Current version" : "Earlier version"}
            </button>{" "}
            <span className="muted">
              {formatDate(v.creationDate)}
              {v.updatingPerson !== undefined && ` · ${v.updatingPerson}`}
            </span>
            {v.changeSet === undefined ? (
              <span className="muted">
                {" "}
                · {v.reasonForUpdate ?? "imported, not edited in Gromatica"}
              </span>
            ) : (
              <span>
                {" "}
                · {v.changeSet.intent}{" "}
                <span className="muted">
                  committed by {v.changeSet.committedBy} · sources:{" "}
                  {v.changeSet.sources.map((s) => s.title).join(", ")}
                </span>
              </span>
            )}
          </li>
        ))}
      </ol>
      {edited && (
        <a
          className="link-button"
          href={`/api/prov?objectid=${encodeURIComponent(props.objectid)}`}
          download={`${props.objectid}.prov.json`}
        >
          Download its provenance (W3C PROV-JSON)
        </a>
      )}
    </>
  );
}

const KINDS: readonly SourceKind[] = ["survey", "dataset", "import", "derived", "manual"];

/** Evidence for the open change set: pick a recorded source or record a new one. */
function Sources() {
  const editing = useEditing();
  const sources = useResource<Source[]>("/sources", editing.dataVersion);
  const [created, setCreated] = useState<Source[]>([]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ kind: "survey" as SourceKind, title: "", uri: "" });
  const { open } = editing;

  if (open === undefined) {
    return (
      <p className="empty">
        Open a change set to say which <Term topic="source">sources</Term> its edits rely on.
      </p>
    );
  }
  if (sources === undefined || sources.status === "loading") return <Skeleton lines={3} />;
  if (sources.status === "error") {
    return <ErrorState what="the sources" message={sources.message} retry={sources.retry} />;
  }
  const all = [...sources.data, ...created.filter((c) => !sources.data.some((s) => s.id === c.id))];
  const linked = all.filter((s) => open.changeSet.sourceIds.includes(s.id));
  const others = all.filter((s) => !open.changeSet.sourceIds.includes(s.id));

  return (
    <div className="sources">
      {linked.length === 0 ? (
        <p className="empty">No sources yet. A change set needs at least one to be committed.</p>
      ) : (
        <ul className="source-list">
          {linked.map((s) => (
            <li key={s.id}>
              <span className="muted">{s.kind}</span> {s.title}
              {s.uri !== undefined && <code className="muted"> {s.uri}</code>}
            </li>
          ))}
        </ul>
      )}
      {editing.canEdit && !adding && (
        <div className="inline-form">
          {others.length > 0 && (
            <select
              className="input"
              aria-label="Add a recorded source"
              value=""
              onChange={(e) => void editing.addSource(e.target.value)}
            >
              <option value="" disabled>
                Add a recorded source…
              </option>
              {others.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.kind})
                </option>
              ))}
            </select>
          )}
          <button type="button" className="button" onClick={() => setAdding(true)}>
            Record a new source…
          </button>
        </div>
      )}
      {adding && (
        <form
          className="inline-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const source = await editing.createSource({
              kind: draft.kind,
              title: draft.title,
              ...(draft.uri.trim() === "" ? {} : { uri: draft.uri.trim() }),
            });
            if (source === undefined) return;
            setCreated([...created, source]);
            if (await editing.addSource(source.id)) {
              setAdding(false);
              setDraft({ ...draft, title: "", uri: "" });
            }
          }}
        >
          <select
            className="input"
            aria-label="Kind of source"
            value={draft.kind}
            onChange={(e) => setDraft({ ...draft, kind: e.target.value as SourceKind })}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <input
            className="input"
            aria-label="Title"
            placeholder="Title, e.g. Site visit 3 Dec 2026"
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            required
            // biome-ignore lint/a11y/noAutofocus: the title is the first thing to fill in.
            autoFocus
          />
          <input
            className="input"
            aria-label="Link (optional)"
            placeholder="Link (optional)"
            value={draft.uri}
            onChange={(e) => setDraft({ ...draft, uri: e.target.value })}
          />
          <button type="submit" className="button primary" disabled={editing.busy}>
            Add source
          </button>
          <button type="button" className="button" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const formatDate = (iso: string | undefined) =>
  iso === undefined ? "date unknown" : dateFormat.format(new Date(iso));
