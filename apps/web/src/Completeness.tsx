/**
 * What the model still lacks under the project's profile (docs/architecture/validation.md,
 * "Completeness profiles"): per required property and class, how many current features lack
 * it. Each count selects and frames those features, so the inspector can fill them in.
 */
import { classLabel, label } from "@epsq/schema";
import { useState } from "react";
import { useTrackActivity } from "./activity.tsx";
import { useResource } from "./api.ts";
import type { RequirementCount } from "./api-types.ts";
import { useEditing } from "./editing.tsx";
import { CityGmlName } from "./help.tsx";
import { ErrorState, Skeleton } from "./states.tsx";
import type { PickedFeature } from "./viewport/viewport.ts";

/** A selected feature known only by objectid and class (it may not be shown). */
export type Member = Omit<PickedFeature, "id"> & { readonly id?: number };

export function Completeness(props: { readonly onSelect: (members: readonly Member[]) => void }) {
  const track = useTrackActivity();
  const editing = useEditing();
  const { profile } = editing;
  const counts = useResource<RequirementCount[]>(
    "/completeness",
    "Checking model completeness",
    editing.dataVersion,
  );
  const [problem, setProblem] = useState<string>();

  if (profile === undefined || counts === undefined || counts.status === "loading") {
    return <Skeleton lines={2} />;
  }
  if (profile.required.length === 0) {
    return <p className="empty">No completeness profile: nothing is required beyond the schema.</p>;
  }
  if (counts.status === "error") {
    return <ErrorState what="the completeness" message={counts.message} retry={counts.retry} />;
  }
  const lacking = counts.data.filter((c) => c.missing > 0);
  const select = (c: RequirementCount) =>
    track("Finding features with missing values", async () => {
      setProblem(undefined);
      const query = new URLSearchParams({ class: c.className, property: c.property });
      const response = await fetch(`/api/features/select?${query}`).catch(() => undefined);
      if (response?.ok !== true) {
        setProblem("Could not find those features: the EPSq server did not answer.");
        return;
      }
      const found = (await response.json()) as { objectids: string[] };
      props.onSelect(found.objectids.map((objectid) => ({ objectid, className: c.className })));
    });
  return (
    <div className="completeness">
      {lacking.length === 0 ? (
        <p className="muted">Every feature has what the profile “{profile.title}” requires.</p>
      ) : (
        <ul className="missing-list" aria-label={`Missing under the profile ${profile.title}`}>
          {lacking.map((c) => (
            <li key={`${c.className} ${c.property}`}>
              <span title={`${c.className} · ${c.property}`}>
                {classLabel(c.className)} · {label(c.property)} <CityGmlName name={c.property} />
              </span>
              <button
                type="button"
                className="link-button"
                title="Select and frame these features"
                onClick={() => void select(c)}
              >
                {c.missing.toLocaleString()} missing
              </button>
            </li>
          ))}
        </ul>
      )}
      {problem !== undefined && (
        <p className="bar-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
