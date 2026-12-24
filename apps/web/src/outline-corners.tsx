/**
 * Correcting the corners of a finished outline: dragged in the 3D view, typed as coordinates in
 * the inspector, or squared into a rectangle. A corner never goes where the outline would not
 * hold (ADR-0006): it stays, and the tool says why.
 */
import {
  type Footprint,
  squareUp,
  toCentimetre,
  toFootprint,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import { useState } from "react";
import { useTrackActivity } from "./activity.tsx";
import type { Corner } from "./build-feature.ts";
import { transform } from "./crs-transform.ts";
import type { Builder } from "./new-feature.tsx";
import { sharedPartSide } from "./part-contact.ts";

/** A corner's place in plan. */
export const planOf = (corner: Corner): Vec2 => [corner.crs[0], corner.crs[1]];

/** The inspector field of a corner's coordinate, which its handle in the 3D view opens. */
export const cornerField = (index: number, axis: "x" | "y") => `corner-${index + 1}-${axis}`;

/** The outline with one corner taken elsewhere, or why that corner stays where it was. */
export function withCorner(
  corners: readonly Corner[],
  index: number,
  corner: Corner,
):
  | { readonly ok: true; readonly corners: Corner[]; readonly footprint: Footprint }
  | { readonly ok: false; readonly problem: string } {
  const next = corners.map((c, i) => (i === index ? corner : c));
  const outline = toFootprint(next.map(planOf));
  return outline.ok
    ? { ok: true, corners: next, footprint: outline.footprint }
    : {
        ok: false,
        problem: `Corner ${index + 1} stays where it was: ${outline.problems.map((p) => p.message).join(" ")}`,
      };
}

/** The ways a tool's finished outline is corrected; `keep` takes the outline that holds. */
export function useCornerMoves(tool: {
  readonly corners: () => readonly Corner[];
  readonly keep: (corners: Corner[], footprint: Footprint) => void;
  readonly refuse: (problem: string) => void;
}) {
  const track = useTrackActivity();
  const place = async (index: number, point: Vec3, to: "ecef" | "database") => {
    const located = await track("Moving the corner", () => transform([point], to));
    const at = located?.[0];
    if (at === undefined) {
      tool.refuse("Could not move the corner: the EPSq server did not answer. Try again.");
      return;
    }
    const corner = to === "ecef" ? { ecef: at, crs: point } : { ecef: point, crs: at };
    const moved = withCorner(tool.corners(), index, corner);
    if (moved.ok) tool.keep(moved.corners, moved.footprint);
    else tool.refuse(moved.problem);
  };
  return {
    /** Take a corner to an Earth-centred place. */
    moveCorner: (index: number, ecef: Vec3) => void place(index, ecef, "database"),
    /** Take a corner to plan coordinates of the database CRS. */
    setCorner(index: number, [x, y]: Vec2) {
      const corner = tool.corners()[index];
      if (corner !== undefined) void place(index, [x, y, corner.crs[2]], "ecef");
    },
    /** Make a roughly rectangular outline exactly rectangular, so every roof fits it. */
    squareCorners() {
      const list = tool.corners();
      if (sharedPartSide(list) !== undefined) return;
      const squared = squareUp(list.map(planOf));
      const outline = squared === undefined ? undefined : toFootprint(squared);
      if (squared === undefined || outline?.ok !== true) return;
      // Earth-centred corners only close a drawing in progress; this comes after, so they stay.
      const corners = list.map((c, i): Corner => {
        const [x, y] = squared[i] ?? planOf(c);
        return { ecef: c.ecef, crs: [x, y, c.crs[2]] };
      });
      tool.keep(corners, outline.footprint);
    },
  };
}

/** The outline's corners by their coordinates, each corrected by typing. */
export function OutlineCorners(props: { readonly builder: Builder }) {
  const { corners, setCorner } = props.builder;
  return (
    <details className="inspector-more">
      <summary>Corners · {corners.length}</summary>
      <ol className="outline-corners">
        {corners.map((corner, i) => {
          const [x, y] = planOf(corner);
          // A corner keeps its number while it moves, and a shared side its two corners.
          const shared = corner.side !== undefined;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the index is the corner's name.
            <li key={i}>
              <span className="muted">{i + 1}</span>
              <Coordinate
                id={cornerField(i, "x")}
                label={`Corner ${i + 1}, X`}
                value={x}
                disabled={shared}
                onChange={(next) => setCorner(i, [next, y])}
              />
              <Coordinate
                id={cornerField(i, "y")}
                label={`Corner ${i + 1}, Y`}
                value={y}
                disabled={shared}
                onChange={(next) => setCorner(i, [x, next])}
              />
            </li>
          );
        })}
      </ol>
      <p className="support">
        X and Y in the database CRS.
        {corners.some((c) => c.side !== undefined) && " A corner on a shared side keeps its place."}
      </p>
    </details>
  );
}

/** A coordinate typed whole: it moves the corner on Enter or on leaving the field; Esc gives up. */
function Coordinate(props: {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly disabled: boolean;
  readonly onChange: (value: number) => void;
}) {
  const shown = toCentimetre(props.value).toFixed(2);
  const [typed, setTyped] = useState<string>();
  const keep = () => {
    const value = Number(typed);
    if (typed !== undefined && typed.trim() !== "" && Number.isFinite(value) && typed !== shown) {
      props.onChange(value);
    }
    setTyped(undefined);
  };
  return (
    <input
      id={props.id}
      className="input"
      type="number"
      step="0.01"
      inputMode="decimal"
      aria-label={props.label}
      disabled={props.disabled}
      value={typed ?? shown}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={keep}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          keep();
        } else if (event.key === "Escape" && typed !== undefined) {
          event.stopPropagation();
          setTyped(undefined);
        }
      }}
    />
  );
}
