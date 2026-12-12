import { Fragment } from "react";
import type { HeightsHere, MapLayer } from "../api-types.ts";
import { Term } from "../help.tsx";
import { Icon } from "../icons.tsx";

const metres = (n: number) => `${n.toFixed(2)} m`;

/** Heights at a clicked point side by side, with their datums: which one is off (R6 step 6). */
export function HeightsCard(props: {
  readonly heights: { readonly reading?: HeightsHere; readonly problem?: string };
  readonly layers: readonly MapLayer[];
  readonly onClose: () => void;
}) {
  const { reading, problem } = props.heights;
  const offset = (n: number) => {
    // Rounded first, so that a few millimetres below read +0.00, not −0.00.
    const cm = Math.round(n * 100);
    return `${cm >= 0 ? "+" : "−"}${(Math.abs(cm) / 100).toFixed(2)} m`;
  };
  return (
    <section
      className="viewport-overlay viewport-status-action viewport-card"
      aria-label="Heights here"
    >
      <header className="viewport-card-header">
        <strong>Heights here</strong>
        <button
          type="button"
          className="icon-button"
          aria-label="Close the heights"
          onClick={props.onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </header>
      {problem !== undefined ? (
        <p role="alert">{problem}</p>
      ) : reading === undefined ? (
        <p className="muted">Reading the heights…</p>
      ) : (
        <>
          <dl className="sheet">
            <dt>Model</dt>
            <dd>
              {metres(reading.at[2])}
              <span className="muted">
                {" "}
                · datum not stated (EPSG:{reading.databaseSrid} is horizontal)
              </span>
            </dd>
            {reading.terrains.map((t) => (
              <Fragment key={t.id}>
                <dt>{t.name}</dt>
                <dd>
                  {metres(t.height)} · {offset(reading.at[2] - t.height)} to the model
                  <span className="muted">
                    {" "}
                    · {t.verticalSrid === undefined ? "datum unknown" : `EPSG:${t.verticalSrid}`}
                  </span>
                </dd>
              </Fragment>
            ))}
            {reading.references.map((r) => (
              <Fragment key={r.layerId}>
                <dt>{r.name}</dt>
                <dd>
                  {metres(r.height)} · {offset(reading.at[2] - r.height)} to the model
                  <span className="muted"> · {r.distance.toFixed(1)} m away in plan</span>
                </dd>
              </Fragment>
            ))}
          </dl>
          {reading.terrains.length === 0 && reading.references.length === 0 && (
            <p className="muted">No terrain or map layer with heights lies here.</p>
          )}
          <p className="muted">
            {props.layers.some((l) => l.kind === "vector")
              ? "References are vector layers' features with heights within 3 m."
              : "Vector layers with heights would be compared here too."}{" "}
            <Term topic="heights-here">More</Term>
          </p>
        </>
      )}
    </section>
  );
}
