/**
 * What the guides of all tools are made of (docs/ux/guidelines.md, "Tools speak where the
 * pointer is"): what a guide says, the keys every tool shares, and the steps many tools have,
 * reading the selection and filling the fields in the inspector.
 */
import type { Command } from "../commands.tsx";
import type { ToolHistory } from "../tool-history.ts";

/** Which tool is under way, as the tool bar names its button. */
export type ToolKind =
  | "make"
  | "part"
  | "roof"
  | "surface-class"
  | "split"
  | "merge"
  | "openings"
  | "group"
  | "point";

/** A key, or keys, and what it does now: "Enter · finish". */
export interface KeyHint {
  readonly keys: string;
  readonly does: string;
}

/**
 * Where the next step happens: in the 3D view, in the inspector's fields, or nowhere while
 * the tool reads what it needs.
 */
export type Where = "view" | "inspector" | "waiting";

export interface ToolGuide {
  readonly kind: ToolKind;
  readonly name: string;
  readonly step: string | undefined;
  readonly where: Where;
  /** What to do next, in one sentence without a final stop. */
  readonly next: string;
  readonly keys: readonly KeyHint[];
  /** Facts that help the step, such as the drawing plane's elevation. */
  readonly notes: readonly string[];
  /** Problems of the step in the 3D view; those of a field stay beside the field. */
  readonly problems: readonly string[];
  /** How many problems the inspector's fields show. */
  readonly fieldProblems: number;
  /** What a click in the 3D view does; "hold" keeps the selection as it is. */
  readonly clicks: "draw" | "point" | "hold";
  /** Steps a button in the view can take, with no field to fill: "Add a window". */
  readonly actions: readonly Command[];
  /** The tool's own steps, which ⌘Z takes back before the change set's; undefined for none. */
  readonly history: ToolHistory | undefined;
  /** Ends the tool: Esc, and the guide's close button. */
  readonly end: Command;
  /** Adds what the tool made to the change set: Enter. Undefined until it can. */
  readonly add: (() => void) | undefined;
}

/** What the tool bar marks on the tool under way: a problem, or a step in the inspector. */
export function attention(guide: ToolGuide): "problem" | "inspector" | undefined {
  if (guide.problems.length > 0 || guide.fieldProblems > 0) return "problem";
  return guide.where === "inspector" ? "inspector" : undefined;
}

/** What a click the tool has no use for says: the next step, and the way out. */
export function idleClick(guide: ToolGuide): string {
  const where = guide.where === "inspector" ? "In the inspector: " : "";
  const out = guide.end.name.charAt(0).toLowerCase() + guide.end.name.slice(1);
  return `${where}${guide.next}${guide.where === "waiting" ? "…" : ""}. Esc to ${out}.`;
}

export const ESC = (does: string): KeyHint => ({ keys: "Esc", does });
export const ENTER_ADDS: KeyHint = { keys: "Enter", does: "add to the change set" };
/** The step's heights and corners have handles in the 3D view. */
export const DRAG: KeyHint = { keys: "Drag", does: "a handle" };
export const end = (name: string, run: () => void): Command => ({ name, key: "Escape", run });

/** What a tool's inputs give: something it can add, the problems that stop it, or nothing yet. */
export type Outcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly problems: readonly string[] }
  | undefined;

/** A read a tool waits for before its first step. */
export type Reading = { readonly status: "loading" | "ok" | "error" } | undefined;

/** A tool reading the selection before it can start: the read under way, or what stops it. */
export function reading(
  part: Reading,
  what: string,
): Pick<ToolGuide, "where" | "next" | "fieldProblems"> | undefined {
  if (part === undefined || part.status === "loading") {
    return { where: "waiting", next: `Reading ${what}`, fieldProblems: 0 };
  }
  if (part.status === "error") {
    return {
      where: "inspector",
      next: `${capital(what)} cannot be read as needed`,
      fieldProblems: 1,
    };
  }
  return undefined;
}

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The fields step of a tool that reshapes: problems stay by the fields, Enter adds when ready. */
export function fieldsStep(
  next: string,
  built:
    | { readonly ok: true }
    | { readonly ok: false; readonly problems: readonly string[] }
    | undefined,
  add: () => Promise<void>,
): Pick<ToolGuide, "where" | "next" | "keys" | "fieldProblems" | "add"> {
  const ready = built?.ok === true;
  return {
    where: "inspector",
    next,
    keys: [...(ready ? [ENTER_ADDS] : []), ESC("cancel")],
    fieldProblems: built?.ok === false ? built.problems.length : 0,
    add: ready ? () => void add() : undefined,
  };
}

/** A fields step whose heights and corners can be dragged in the 3D view too. */
export const withHandles = <T extends Pick<ToolGuide, "keys">>(step: T): T => ({
  ...step,
  keys: [DRAG, ...step.keys],
});

/** What a step has unless it says otherwise. */
export const quiet = {
  notes: [],
  problems: [],
  fieldProblems: 0,
  actions: [],
  history: undefined,
  add: undefined,
} as const;
