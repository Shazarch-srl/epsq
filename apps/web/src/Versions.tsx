import type { ContainedFeature, FeatureVersionRecord } from "@epsq/core";
import { classLabel, label } from "@epsq/schema";
import { useResource } from "./api.ts";
import { Evidence, Proposers, StoredValues } from "./compare.tsx";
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
  const edited = versions.data.some((v) => v.changeSet !== undefined || v.endedBy !== undefined);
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
            {v.endedBy !== undefined && (
              <p>
                Removed on {formatDate(v.terminationDate)} by {v.endedBy.committedBy} ·{" "}
                {v.endedBy.intent}
              </p>
            )}
            {(v.changes?.length ?? 0) + contained(v).length + unlisted(v).length > 0 && (
              <ul className="version-changes">
                {v.changes?.map((c) => {
                  const evidence = v.changeSet?.evidence[c.property];
                  return (
                    <li key={c.property}>
                      {label(c.property)}: <StoredValues values={c.before} /> →{" "}
                      <StoredValues values={c.after} />
                      {evidence !== undefined && <Evidence>{evidence}</Evidence>}
                    </li>
                  );
                })}
                {unlisted(v).map(([property, evidence]) => (
                  <li key={property}>
                    {label(property)} set
                    <Evidence>{evidence}</Evidence>
                  </li>
                ))}
                {contained(v).map(([what, features]) => (
                  <li key={what}>
                    {what}: {counted(features)}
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

/** Evidence of values the version's changes do not list, as for a feature's first version. */
const unlisted = (v: FeatureVersionRecord) =>
  Object.entries(v.changeSet?.evidence ?? {}).filter(
    ([property]) => !v.changes?.some((c) => c.property === property),
  );

/** What the version's change set added and removed inside it, when anything. */
const contained = (v: FeatureVersionRecord) =>
  (
    [
      ["Added", v.changeSet?.added ?? []],
      ["Removed", v.changeSet?.removed ?? []],
    ] as const
  ).filter(([, features]) => features.length > 0);

/** "door, window", "2 roof surfaces": the features by class, in plain words. */
const counted = (features: readonly ContainedFeature[]) => {
  const byClass = new Map<string, number>();
  for (const f of features) {
    const what = classLabel(f.className).toLowerCase();
    byClass.set(what, (byClass.get(what) ?? 0) + 1);
  }
  return [...byClass].map(([what, n]) => (n === 1 ? what : `${n} ${what}s`)).join(", ");
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const formatDate = (iso: string | undefined) =>
  iso === undefined ? "date unknown" : dateFormat.format(new Date(iso));
