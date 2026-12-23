/**
 * Dragging in the 3D view what the tool under way made: its grips are shown as handles, a
 * drag sets the same value as the grip's field, and the shape is outlined as it will be while
 * its mesh is prepared.
 */
import {
  type CrsView,
  crsView,
  crsViewPoints,
  fromCrsView,
  shapeRings,
  toCrsView,
  type Vec3,
} from "@epsq/geometry";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTrackActivity } from "../activity.tsx";
import { transform } from "../crs-transform.ts";
import { draggedHeight, type Grip, type Grips, gripText } from "./grips.ts";
import type { Handle, HandleChange } from "./handles.ts";
import type { Viewport } from "./viewport.ts";

/** One press of an arrow key moves a handle this far (m). */
const NUDGE = 0.1;
/** The view of a place serves its surroundings this far (m) before another is read. */
const PLACE = 100;

/** The place in the database CRS whose view serves `at`. */
export const placeOf = (at: Vec3): Vec3 => [
  Math.round(at[0] / PLACE) * PLACE,
  Math.round(at[1] / PLACE) * PLACE,
  Math.round(at[2] / PLACE) * PLACE,
];

/** How the 3D view shows the surroundings of `at`; undefined until PostGIS has said. */
function useCrsView(at: Vec3 | undefined, onProblem: (message: string) => void) {
  const track = useTrackActivity();
  const [view, setView] = useState<CrsView>();
  const key = at === undefined ? undefined : placeOf(at).join(" ");
  useEffect(() => {
    if (key === undefined) return;
    const place = key.split(" ").map(Number) as [number, number, number];
    const controller = new AbortController();
    void track("Placing the handles", () =>
      transform(crsViewPoints(place), "ecef", controller.signal),
    ).then((points) => {
      if (controller.signal.aborted) return;
      if (points !== undefined) setView(crsView(place, points));
      else {
        onProblem(
          "The handles could not be placed: the EPSq server did not answer. The fields still work.",
        );
      }
    });
    return () => controller.abort();
  }, [key, track, onProblem]);
  return key === undefined ? undefined : view;
}

/** Shows a grip's field in the inspector, ready to be typed over. */
function openField(id: string) {
  const field =
    document.getElementById(id) ?? document.querySelector<HTMLElement>(`[name="${id}"]`);
  field?.closest("details")?.setAttribute("open", "");
  field?.focus();
  if (field instanceof HTMLInputElement) field.select();
}

/** The handle of a grip, Earth-centred. */
function handleOf(grip: Grip, view: CrsView): Handle {
  const corner = grip.kind === "corner" ? grip : undefined;
  const count = corner?.outline.length ?? 0;
  const before =
    corner === undefined
      ? []
      : [2, 1].flatMap((back) => {
          const i = corner.index - back;
          if (i < 0 && !corner.closed) return [];
          return [corner.outline[(i + count) % count] as Vec3];
        });
  const keys = corner === undefined ? "Up and down arrows change it" : "Arrows move it";
  return {
    id: grip.id,
    at: toCrsView(view, grip.at),
    moves: corner === undefined ? "up" : "level",
    text: gripText(grip),
    description: `${gripText(grip)}. ${keys}, Enter opens its field`,
    before: before.map((p) => toCrsView(view, p)),
    own: (corner?.outline ?? []).map((p) => toCrsView(view, p)),
  };
}

/** Shows the grips of the tool under way in the view; returns what its handles call. */
export function useGrips(options: {
  readonly viewport: RefObject<Viewport | undefined>;
  readonly tool: Grips | undefined;
  readonly onProblem: (message: string) => void;
}) {
  const { viewport, tool, onProblem } = options;
  const view = useCrsView(tool?.grips[0]?.at, onProblem);
  const [dragging, setDragging] = useState(false);
  const { grips, shapes } = tool ?? {};
  const handles = useMemo(
    () =>
      view === undefined || grips === undefined ? [] : grips.map((grip) => handleOf(grip, view)),
    [view, grips],
  );
  useEffect(() => {
    const lines =
      !dragging || view === undefined || shapes === undefined
        ? []
        : shapes.flatMap(shapeRings).map((ring) => ring.map((p) => toCrsView(view, p)));
    viewport.current?.showHandles(handles, lines);
  }, [viewport, handles, shapes, dragging, view]);

  /** The drag under way has moved its grip already. */
  const started = useRef(false);
  const latest = useRef({ tool, view });
  latest.current = { tool, view };
  /** The height or the outline the grip gives when taken to `to`, Earth-centred. */
  const drag = useCallback(
    (grip: Grip, to: Vec3, at: CrsView) => {
      if (grip.kind === "height") {
        const raised = fromCrsView(at, to)[2] - grip.at[2];
        grip.set(draggedHeight(grip, grip.value + raised));
        return;
      }
      const outline = grip.outline.map((p, i) => (i === grip.index ? to : toCrsView(at, p)));
      viewport.current?.showSketch(outline, grip.closed);
    },
    [viewport],
  );
  const onHandle = useCallback(
    (id: string, change: HandleChange) => {
      const { tool: now, view: at } = latest.current;
      const grip = now?.grips.find((g) => g.id === id);
      if (now === undefined || at === undefined || grip === undefined) return;
      const { history } = now;
      switch (change.kind) {
        case "open":
          openField(grip.field);
          return;
        case "drag":
          if (!started.current) history.settle();
          started.current = true;
          setDragging(grip.kind === "height");
          drag(grip, change.to, at);
          return;
        case "nudge": {
          const [right, up] = change.by.map((n) => n * NUDGE) as [number, number];
          if (grip.kind === "height") {
            if (up !== 0) grip.set(draggedHeight(grip, grip.value + up));
          } else {
            const [x, y, z] = grip.at;
            grip.drop(toCrsView(at, [x + right, y + up, z]));
          }
          return;
        }
        case "drop":
        case "cancel":
          started.current = false;
          setDragging(false);
          if (grip.kind === "corner") {
            viewport.current?.showSketch([]);
            if (change.kind === "drop") grip.drop(change.to);
          } else if (change.kind === "cancel") history.abandon();
          else history.settle();
      }
    },
    [drag, viewport],
  );
  return onHandle;
}
