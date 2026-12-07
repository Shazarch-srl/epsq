import type { FeatureVersionRecord } from "@epsq/core";
import { label } from "@epsq/schema";
import { useResource } from "./api.ts";
import { Proposers, StoredValues } from "./compare.tsx";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

/**
 * The versions of a feature, newest first, each with why, by whom and from which sources it
 * was made, and what it changed from the one before (roadmap R4).
 */
export function Versions(props: {
  readonly objectid: string | undefined;
  readonly onSelect: (id: number) => void;
}) {
  const { dataVersion } = useEditing();
  const versions = useResource<FeatureVersionRecord[]>(
    props.objectid === undefined ? null : `/history?objectid=${encodeURIComponent(props.objectid)}`,
    "Loading feature history",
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
                · {v.reasonForUpdate ?? "imported, not edited in EPSq"}
              </span>
            ) : (
              <span>
                {" "}
                · {v.changeSet.intent}{" "}
                <span className="muted">
                  committed by {v.changeSet.committedBy} · sources:{" "}
                  {v.changeSet.sources
                    .map(
                      (s) =>
                        `${s.title} (${s.kind}${s.capturedAt === undefined ? "" : `, ${dateOnly.format(new Date(s.capturedAt))}`})`,
                    )
                    .join(", ")}
                </span>
              </span>
            )}
            {v.changes !== undefined && v.changes.length > 0 && (
              <ul className="version-changes">
                {v.changes.map((c) => (
                  <li key={c.property}>
                    {label(c.property)}: <StoredValues values={c.before} /> →{" "}
                    <StoredValues values={c.after} />
                  </li>
                ))}
              </ul>
            )}
            {v.changeSet !== undefined && <Proposers proposers={v.changeSet.proposedBy} />}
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

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const formatDate = (iso: string | undefined) =>
  iso === undefined ? "date unknown" : dateFormat.format(new Date(iso));
