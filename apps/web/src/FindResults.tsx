import { type FeatureQuery, type FeatureSummary, MAX_OBJECTIDS } from "@epsq/core";
import { useEffect, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { type Sent, send } from "./api.ts";
import type { Member } from "./Completeness.tsx";
import { FeatureRow, type OpenFeatureMenu } from "./FeatureRow.tsx";
import { useOpenFindings } from "./findings.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

/** Found features listed at a time; "Show more" adds as many again. */
const FOUND = 50;

interface Page {
  /** How many match, up to MAX_OBJECTIDS; `more` when more do. */
  readonly total: number;
  readonly more?: true;
  readonly features: readonly FeatureSummary[];
}

/**
 * Every feature `query` finds, up to as many as one change may edit, to select them: what
 * Select all selects, here or for a search Ask EPSq made.
 */
export async function findAll(query: FeatureQuery): Promise<Sent<readonly FeatureSummary[]>> {
  const sent = await send<Page>("POST", "/features/find", { ...query, all: true });
  return sent.ok ? { ok: true, data: sent.data.features } : sent;
}

type Found =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string }
  | ({ readonly status: "ok" } & Page);

/** The features a query finds, a page at a time, with how many match and Select all. */
export function FindResults(props: {
  readonly query: FeatureQuery;
  /** A new value finds again, e.g. after a commit. */
  readonly version: number;
  readonly selectedId: number | undefined;
  readonly group: ReadonlySet<string>;
  readonly onSelect: (id: number) => void;
  readonly onToggle: (feature: Member) => void;
  readonly onSelectMany: (features: readonly Member[]) => void;
  readonly onMenu: OpenFeatureMenu;
}) {
  // Typing and choosing filters change the query often: ask once it rests.
  const key = JSON.stringify(props.query);
  const [debounced, setDebounced] = useState(key);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(key), 250);
    return () => clearTimeout(timer);
  }, [key]);
  const [found, setFound] = useState<Found>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  usePendingActivity("Searching for features", found.status === "loading" || busy);
  const [problem, setProblem] = useState<string>();
  const findings = useOpenFindings();

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` and `attempt` find again.
  useEffect(() => {
    let current = true;
    setFound({ status: "loading" });
    setProblem(undefined);
    void send<Page>("POST", "/features/find", { ...JSON.parse(debounced), limit: FOUND }).then(
      (sent) => {
        if (!current) return;
        setFound(sent.ok ? { status: "ok", ...sent.data } : { status: "error", ...sent });
      },
    );
    return () => {
      current = false;
    };
  }, [debounced, props.version, attempt]);

  if (found.status === "loading") return <Skeleton lines={3} />;
  if (found.status === "error") {
    return (
      <ErrorState
        what="the search"
        message={found.message}
        retry={() => setAttempt((n) => n + 1)}
      />
    );
  }
  if (found.total === 0) {
    return (
      <p className="empty">
        No matches.{" "}
        {props.query.text === undefined
          ? "Adjust the filters."
          : "Try a shorter name, a full ID or fewer filters."}
      </p>
    );
  }

  const query = JSON.parse(debounced) as FeatureQuery;
  const showMore = async () => {
    setBusy(true);
    const sent = await send<Page>("POST", "/features/find", {
      ...query,
      limit: FOUND,
      offset: found.features.length,
    });
    setBusy(false);
    if (!sent.ok) setProblem(sent.message);
    else setFound({ ...found, features: [...found.features, ...sent.data.features] });
  };
  const selectAll = async () => {
    if (found.features.length >= found.total) return props.onSelectMany(found.features);
    setBusy(true);
    const sent = await findAll(query);
    setBusy(false);
    if (!sent.ok) setProblem(sent.message);
    else props.onSelectMany(sent.data);
  };
  const left = found.total - found.features.length;
  return (
    <>
      <div className="find-summary" role="status">
        <span>
          {found.more && "More than "}
          <strong>{found.total.toLocaleString()}</strong> found
        </span>
        {found.total > 1 && (
          <button
            type="button"
            className="link-button"
            disabled={busy}
            title={
              found.more
                ? `Selects the first ${MAX_OBJECTIDS.toLocaleString()}, as many as one change may edit`
                : "Select them all, to edit them together in the inspector"
            }
            onClick={() => void selectAll()}
          >
            Select all
          </button>
        )}
      </div>
      {problem !== undefined && (
        <p className="bar-problem" role="alert">
          {problem}
        </p>
      )}
      <ul className="tree" aria-label="Features found">
        {found.features.map((feature) => (
          <li key={feature.id}>
            <FeatureRow
              feature={feature}
              current={feature.id === props.selectedId || props.group.has(feature.objectid)}
              findings={findings.get(feature.objectid) ?? []}
              onSelect={props.onSelect}
              onToggle={props.onToggle}
              onMenu={props.onMenu}
              showClass
            />
          </li>
        ))}
        {left > 0 && (
          <li>
            <button
              type="button"
              className="link-button tree-more"
              disabled={busy}
              onClick={() => void showMore()}
            >
              Show {Math.min(left, FOUND).toLocaleString()} more
              {!found.more && ` of ${left.toLocaleString()}`}
            </button>
          </li>
        )}
      </ul>
    </>
  );
}
