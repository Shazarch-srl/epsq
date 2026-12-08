import { useEffect, useState } from "react";
import { useResource } from "./api.ts";
import type { DefectLines, GeometryCheck } from "./api-types.ts";
import { ErrorState } from "./states.tsx";

/**
 * The geometry checks a change set gets, run on request on the shape as stored (roadmap R5),
 * the terrain under it included (R6): defects already in the data, each one outlined in the
 * 3D view and its surface selectable.
 */
export function ShapeCheck(props: {
  readonly objectid: string;
  readonly onLocate: (objectid: string) => void;
  readonly onShowDefect: (at: DefectLines) => void;
}) {
  const { onShowDefect } = props;
  const [asked, setAsked] = useState(0);
  const [shown, setShown] = useState<number>();
  const checked = useResource<GeometryCheck>(
    asked === 0 ? null : `/geometry-check?objectid=${encodeURIComponent(props.objectid)}`,
    "Checking the geometry",
    asked,
  );
  // The outline belongs to this check: it goes with it, and with each new run.
  useEffect(() => () => onShowDefect([]), [onShowDefect]);
  const again = () => {
    setAsked((n) => n + 1);
    setShown(undefined);
    onShowDefect([]);
  };
  if (checked === undefined || checked.status === "loading") {
    return (
      <div className="shape-check">
        <button
          type="button"
          className="link-button"
          disabled={checked !== undefined}
          onClick={again}
        >
          {checked === undefined ? "Check the geometry" : "Checking the geometry…"}
        </button>
        <p className="muted">
          The checks a change set's shapes get, on the shape as it is stored: what is wrong with it
          already, and whether it stands on the terrain where a terrain layer lies under it.
        </p>
      </div>
    );
  }
  if (checked.status === "error") {
    return <ErrorState what="the geometry check" message={checked.message} retry={checked.retry} />;
  }
  const { polygons, findings } = checked.data;
  const count = `${polygons} polygon${polygons === 1 ? "" : "s"}`;
  const show = (index: number, at: DefectLines) => {
    const hide = shown === index;
    setShown(hide ? undefined : index);
    onShowDefect(hide ? [] : at);
  };
  return (
    <div className="shape-check" role="status">
      <p>
        {findings.length === 0
          ? `No defects in its ${count}.`
          : `${findings.length} defect${findings.length === 1 ? "" : "s"} already in the data, in its ${count}:`}{" "}
        <button type="button" className="link-button" onClick={again}>
          Check again
        </button>
      </p>
      {findings.length > 0 && (
        <ul className="finding-list">
          {findings.map((f, index) => (
            <li
              key={JSON.stringify([f.objectid, f.details])}
              className={`finding severity-${f.severity}`}
            >
              <span className="finding-severity">In the data</span>
              <span className="finding-message">{f.message}</span>
              {f.at.length > 0 && (
                <button
                  type="button"
                  className="link-button"
                  aria-pressed={shown === index}
                  title="Outline it in the 3D view, seen through what is in front, and point the camera at it"
                  onClick={() => show(index, f.at)}
                >
                  {shown === index ? "Hide in the view" : "Show in the view"}
                </button>
              )}
              {f.objectid !== undefined && f.objectid !== props.objectid && (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => f.objectid && props.onLocate(f.objectid)}
                >
                  Select {f.objectid}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
