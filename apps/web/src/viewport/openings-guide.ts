/** The guide of windows and doors (O): placed on the walls, sized in the inspector. */
import { OPENING_CLASS, type OpeningKind } from "@epsq/geometry";
import { classLabel } from "@epsq/schema";
import type { Opener } from "../openings.tsx";
import {
  capital,
  ENTER_ADDS,
  ESC,
  end,
  type KeyHint,
  type Outcome,
  quiet,
  type Reading,
  reading,
  type ToolGuide,
} from "./guide-parts.ts";

const KINDS = Object.keys(OPENING_CLASS) as OpeningKind[];
const kindLabel = (kind: OpeningKind) => classLabel(OPENING_CLASS[kind]).toLowerCase();

/** Windows and doors (O): placed with clicks on the walls, sized in the inspector. */
export function openingsGuide(
  opener: Pick<
    Opener,
    "target" | "placing" | "sized" | "corners" | "place" | "discard" | "cancel" | "add"
  > & {
    readonly read: Reading;
    readonly openings: { readonly ok: boolean } | undefined;
    readonly draft: { readonly kind: OpeningKind } | undefined;
    readonly built: Outcome;
  },
): ToolGuide {
  const what =
    opener.target === undefined ? "feature" : classLabel(opener.target.className).toLowerCase();
  const base = {
    ...quiet,
    kind: "openings",
    name: "Windows and doors",
    end: end("Close windows and doors", opener.cancel),
    clicks: "hold",
  } as const;
  const read = reading(opener.read, "its walls");
  if (read !== undefined) return { ...base, ...read, step: "Reading", keys: [ESC("close")] };
  if (opener.openings?.ok === false) {
    return {
      ...base,
      step: undefined,
      where: "inspector",
      next: "Its openings cannot be changed here",
      keys: [ESC("close")],
      fieldProblems: 1,
    };
  }
  const draft = opener.draft;
  if (draft === undefined) {
    return {
      ...base,
      step: `In the walls of the ${what}`,
      where: "view",
      next: "Add a window or a door",
      keys: [ESC("close")],
      fieldProblems: 0,
      actions: KINDS.map((kind) => ({
        name: `Add a ${kindLabel(kind)}`,
        run: () => opener.place(kind),
      })),
    };
  }
  const leave = end(`Leave the ${kindLabel(draft.kind)}`, opener.discard);
  const look: KeyHint = { keys: "F", does: "face the wall" };
  if (opener.placing) {
    const label = kindLabel(draft.kind);
    return {
      ...base,
      step: opener.sized
        ? `Placing a ${label}`
        : `Placing a ${label} · corner ${opener.corners + 1} of 2`,
      where: "view",
      next: opener.sized
        ? `Click where the ${label} goes on a wall`
        : opener.corners === 0
          ? `Click one corner of the ${label} on a wall`
          : "Click the opposite corner",
      keys: [look, ESC("leave it")],
      fieldProblems: 0,
      clicks: "point",
      end: leave,
    };
  }
  const ready = opener.built?.ok === true;
  return {
    ...base,
    step: `${capital(kindLabel(draft.kind))} placed`,
    where: "inspector",
    next: ready ? "Check its size and position, then add it" : "Correct its size and position",
    keys: [...(ready ? [ENTER_ADDS] : []), look, ESC("leave it")],
    fieldProblems: opener.built?.ok === false ? opener.built.problems.length : 0,
    end: leave,
    add: ready ? () => void opener.add() : undefined,
  };
}
