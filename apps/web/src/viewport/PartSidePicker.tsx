import { buildingPartSideHeight } from "@epsq/geometry";
import { useEffect, useRef } from "react";
import type { PartSideChoices } from "./viewport.ts";

/** Disambiguate base edges at different heights only when they overlap in the view. */
export function PartSidePicker(props: {
  readonly choices: PartSideChoices;
  readonly onPreview: (index: number) => void;
  readonly onChoose: (index: number | undefined) => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  return (
    <section
      className="viewport-overlay viewport-card part-side-picker"
      aria-label="Choose a base edge"
      style={{
        left: `clamp(var(--space-3), ${props.choices.x}px, 50%)`,
        top: `clamp(var(--space-3), ${props.choices.y}px, 55%)`,
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        props.onChoose(undefined);
      }}
    >
      <strong>Choose a base edge</strong>
      {props.choices.options.map((side, i) => {
        const height = buildingPartSideHeight(side);
        const elevation =
          height === undefined
            ? `${side.ends[0][2].toFixed(2)} to ${side.ends[1][2].toFixed(2)} m`
            : `${height.toFixed(2)} m`;
        return (
          <button
            ref={i === 0 ? first : undefined}
            className="button part-side-option"
            type="button"
            key={side.id}
            onFocus={() => props.onPreview(i)}
            onPointerEnter={() => props.onPreview(i)}
            onClick={() => props.onChoose(i)}
          >
            <span>{side.label}</span>
            <span className="muted">{elevation}</span>
          </button>
        );
      })}
      <button className="link-button" type="button" onClick={() => props.onChoose(undefined)}>
        Cancel
      </button>
    </section>
  );
}
