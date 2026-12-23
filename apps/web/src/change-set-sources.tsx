/**
 * The sources of the open change set (ADR-0004): those it cites, and a recorded source to
 * add or a new one to record. A change set commits only with one. A photo kept on a wall links
 * to it, to compare with what was drawn from it (ADR-0037).
 */
import type { Source, SourceKind } from "@epsq/core";
import { useState } from "react";
import { useResource } from "./api.ts";
import type { FacadeImage, StoredFinding } from "./api-types.ts";
import { useEditing } from "./editing.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

/** The rule that asks for a source; its finding is fixed in the Sources section. */
const SOURCE_RULE = "provenance.change-set-source";

/** Whether `finding` is the open one that asks the change set for a source. */
export const missingSource = (finding: StoredFinding) =>
  finding.ruleId === SOURCE_RULE && finding.status === "open";

const KINDS: readonly SourceKind[] = ["survey", "dataset", "import", "derived", "manual"];

/** Evidence for the open change set: pick a recorded source or record a new one. */
export function Sources(props: { readonly onSelectObject: (objectid: string) => void }) {
  const editing = useEditing();
  const { open } = editing;
  // A tool may record a source and cite it at once, as laying a texture does: read them again.
  const version = `${editing.dataVersion} ${open?.changeSet.sourceIds.join(" ")}`;
  const sources = useResource<Source[]>("/sources", "Loading sources", version);
  const images = useResource<FacadeImage[]>(
    "/facade-images",
    "Loading the images on walls",
    version,
  );
  const [created, setCreated] = useState<Source[]>([]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ kind: "survey" as SourceKind, title: "", uri: "" });

  if (open === undefined) return null;
  if (sources === undefined || sources.status === "loading") return <Skeleton lines={3} />;
  if (sources.status === "error") {
    return <ErrorState what="the sources" message={sources.message} retry={sources.retry} />;
  }
  const all = [...sources.data, ...created.filter((c) => !sources.data.some((s) => s.id === c.id))];
  const linked = all.filter((s) => open.changeSet.sourceIds.includes(s.id));
  const others = all.filter((s) => !open.changeSet.sourceIds.includes(s.id));
  const sourceFinding = open.findings.some(missingSource);

  return (
    <div className="sources">
      {linked.length === 0 && (!sourceFinding || open.changeSet.status === "rejected") && (
        <p className="empty">No sources.</p>
      )}
      {linked.length > 0 && (
        <ul className="source-list">
          {linked.map((s) => (
            <li key={s.id}>
              <span className="muted">{s.kind}</span> {s.title}{" "}
              {s.uri !== undefined && <code className="muted">{s.uri} </code>}
              {images?.status === "ok" &&
                images.data
                  .filter((i) => i.source.id === s.id)
                  .map((i) => (
                    <button
                      key={i.id}
                      type="button"
                      className="link-button"
                      title={`Select ${i.surface}, where the image is laid`}
                      onClick={() => props.onSelectObject(i.surface)}
                    >
                      Select its wall
                    </button>
                  ))}
            </li>
          ))}
        </ul>
      )}
      {images?.status === "error" && (
        <p className="import-problem" role="alert">
          The images on walls cannot be listed: {images.message}{" "}
          <button type="button" className="link-button" onClick={images.retry}>
            Try again
          </button>
        </p>
      )}
      {editing.canEdit && !adding && (
        <div className="inline-form">
          {others.length > 0 && (
            <select
              className="input"
              aria-label="Add existing source"
              value=""
              onChange={(e) => void editing.addSource(e.target.value)}
            >
              <option value="" disabled>
                Add existing source…
              </option>
              {others.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.kind})
                </option>
              ))}
            </select>
          )}
          <button type="button" className="button" onClick={() => setAdding(true)}>
            Record new source…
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
