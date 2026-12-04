/**
 * How complete the model is under the project's profile (docs/architecture/validation.md,
 * "Completeness profiles"): per required property and class, how many current features lack
 * it, with a way to fill those in through a bulk edit.
 */
import { label } from "@gromatica/schema";
import { useResource } from "./api.ts";
import type { RequirementCount } from "./api-types.ts";
import type { MissingPreset } from "./BulkEdit.tsx";
import { useEditing } from "./editing.tsx";
import { CityGmlName } from "./help.tsx";
import { ErrorState, Skeleton } from "./states.tsx";

export function Completeness(props: { readonly onFillIn: (missing: MissingPreset) => void }) {
  const editing = useEditing();
  const { profile } = editing;
  const counts = useResource<RequirementCount[]>("/completeness", editing.dataVersion);

  if (profile === undefined || counts === undefined || counts.status === "loading") {
    return <Skeleton lines={2} />;
  }
  if (profile.required.length === 0) {
    return (
      <p className="empty">
        This project has no completeness profile, so nothing is required beyond the schema. A
        profile names the properties every feature of a class must have; the administrator sets it
        with GROMA_PROFILE.
      </p>
    );
  }
  if (counts.status === "error") {
    return <ErrorState what="the completeness" message={counts.message} retry={counts.retry} />;
  }
  return (
    <div className="completeness">
      <p className="muted">
        Profile “{profile.title}”, version {profile.version}: what every feature must have.
        Validation warns about features a change set leaves without it.
      </p>
      <ul className="completeness-list">
        {counts.data.map((c) => {
          const complete = c.features - c.missing;
          const share = c.features === 0 ? 1 : complete / c.features;
          return (
            <li key={`${c.className} ${c.property}`}>
              <span className="completeness-name">
                {label(c.className)} · {label(c.property)} <CityGmlName name={c.property} />
              </span>
              <span className="completeness-bar" aria-hidden="true">
                <span style={{ width: `${(share * 100).toFixed(1)}%` }} />
              </span>
              <span className={c.missing === 0 ? "muted" : undefined}>
                {complete.toLocaleString()} of {c.features.toLocaleString()} have it
                {c.missing > 0 && ` · ${c.missing.toLocaleString()} missing`}
              </span>
              {c.missing > 0 &&
                (editing.canEdit ? (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => props.onFillIn({ className: c.className, property: c.property })}
                  >
                    Fill in the{" "}
                    {c.missing === 1 ? "missing one" : `${c.missing.toLocaleString()} missing`}
                  </button>
                ) : (
                  <span className="muted">Open a change set to fill them in.</span>
                ))}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
