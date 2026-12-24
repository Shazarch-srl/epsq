/**
 * The keys of every tool that puts corners down in the 3D view, an outline or a cut: a length
 * or coordinates typed for the next corner, guides (P), Enter and Backspace.
 */
import { sub, type Vec3 } from "@epsq/geometry";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { useTrackActivity } from "../activity.tsx";
import type { Command } from "../commands.tsx";
import { transform } from "../crs-transform.ts";
import { readTyped, typeKey } from "./typed-corner.ts";
import type { Viewport } from "./viewport.ts";

/** The drawing the keys act on. */
export interface KeyedDrawing {
  /** The corners put down so far. */
  readonly count: number;
  /** Enter with nothing typed; undefined when the drawing finishes by itself. */
  readonly finish: (() => void) | undefined;
  readonly removeLast: () => void;
}

/** How far (m) below and above the zero level the line through typed coordinates reaches. */
const VERTICAL = 1000;

/** The keys of the drawing under way, none when `drawing` is undefined. */
export function useDrawingKeys(options: {
  readonly viewport: RefObject<Viewport | undefined>;
  readonly drawing: KeyedDrawing | undefined;
  readonly onProblem: (message: string) => void;
}) {
  const { viewport, drawing, onProblem } = options;
  const track = useTrackActivity();
  const [typed, setTypedState] = useState("");
  // Mirrors `typed`: Enter right after a digit, before the next render, counts that digit.
  const typedNow = useRef("");
  const setTyped = useCallback((next: string) => {
    typedNow.current = next;
    setTypedState(next);
  }, []);
  // Guides last as long as the drawing; a guide that found no line says so until the next try.
  const [guides, setGuides] = useState(0);
  const [guideMissed, setGuideMissed] = useState(false);
  const active = drawing !== undefined;
  const count = drawing?.count;
  /** The corner about to arrive was typed: what is typed since belongs to the next one. */
  const byKeys = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new corner or step starts afresh.
  useEffect(() => {
    if (!byKeys.current) setTyped("");
    byKeys.current = false;
    setGuideMissed(false);
  }, [active, count, setTyped]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new drawing starts without guides.
  useEffect(() => setGuides(0), [active]);

  const latest = useRef(drawing);
  latest.current = drawing;
  /** Put the corner `text` says; the reason when it cannot go there. */
  const place = useCallback(
    async (text: string): Promise<string | undefined> => {
      const read = readTyped(text);
      if (read === undefined) return "Type X, a space, then Y; or a length alone.";
      if (read.kind === "length") {
        byKeys.current = viewport.current?.putCornerAlong(read.metres) === true;
        return;
      }
      const [x, y] = read.at;
      const ends: Vec3[] = [
        [x, y, -VERTICAL],
        [x, y, VERTICAL],
      ];
      const [below, above] = (await track("Placing a corner", () => transform(ends, "ecef"))) ?? [];
      if (latest.current === undefined) return;
      if (below === undefined || above === undefined) {
        return "Could not place the corner: the EPSq server did not answer. Try again.";
      }
      const line = { origin: below, direction: sub(above, below) };
      byKeys.current = viewport.current?.putCornerOn(line) === true;
      return byKeys.current ? undefined : "No corner can go there: check the coordinates.";
    },
    [viewport, track],
  );
  // Corners go down in the order they are typed, however long the server takes over each.
  const queue = useRef(Promise.resolve());
  const put = useCallback(() => {
    const text = typedNow.current;
    setTyped("");
    queue.current = queue.current.then(async () => {
      const problem = await place(text);
      if (problem === undefined) return;
      if (typedNow.current === "") setTyped(text);
      onProblem(problem);
    });
  }, [place, onProblem, setTyped]);

  // The keys work wherever focus is, except where they type or press.
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (target instanceof HTMLSelectElement) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const pressing = target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement;
      const text = typedNow.current;
      const next = event.key === " " && pressing ? undefined : typeKey(text, event.key);
      const action =
        next !== undefined
          ? () => setTyped(next)
          : event.key === "Enter" && !pressing
            ? text === ""
              ? latest.current?.finish
              : put
            : event.key === "Backspace"
              ? text === ""
                ? latest.current?.removeLast
                : () => setTyped(text.slice(0, -1))
              : undefined;
      if (action === undefined) return;
      event.preventDefault();
      action();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, put, setTyped]);

  const read = readTyped(typed);
  const away = read?.kind === "length" ? read.metres : undefined;
  const guide: Command = {
    name:
      away === undefined
        ? "Add a guide along the facade or edge at the pointer"
        : `Add a guide ${typed} m from the facade or edge at the pointer`,
    key: "p",
    run() {
      const added = viewport.current?.addGuide(away ?? 0) === true;
      setTyped("");
      setGuideMissed(!added);
      if (added) setGuides((n) => n + 1);
    },
  };
  return { typed, clearTyped: () => setTyped(""), guides, guideMissed, guide };
}
