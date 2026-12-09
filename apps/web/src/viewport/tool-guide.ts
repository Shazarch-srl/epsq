/**
 * The tool under way, described once for the 3D view and the tool bar (docs/ux/guidelines.md,
 * "Tools speak where the pointer is"): its name and step, what to do next and where, the keys
 * that help, its problems, what a click in the view does, and how it ends. Every tool is
 * described the same way, so every tool guides the same way.
 */
import { OPENING_CLASS, type OpeningKind } from "@epsq/geometry";
import { classLabel, faceOf } from "@epsq/schema";
import type { Command } from "../commands.tsx";
import type { Grouper } from "../group.tsx";
import type { Maker } from "../makers.ts";
import type { Merger } from "../merge.tsx";
import type { Builder } from "../new-feature.tsx";
import type { Opener } from "../openings.tsx";
import type { PointRequest } from "../reference-view.tsx";
import type { RoofCorrector } from "../roof-correction.tsx";
import type { Splitter } from "../split.tsx";
import type { SurfaceClasser } from "../surface-classes.tsx";
import { isPointKind } from "../tool-inputs.ts";
import type { GuideCoverage } from "./viewport.ts";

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

/** What a tool makes, in lower case: "tree or plant". */
export const makerLabel = (maker: Maker) => faceOf(maker.className).label.toLowerCase();

const ESC = (does: string): KeyHint => ({ keys: "Esc", does });
const ENTER_ADDS: KeyHint = { keys: "Enter", does: "add to the change set" };
const end = (name: string, run: () => void): Command => ({ name, key: "Escape", run });

/** What the 3D view knows of the drawing under way, beside the builder's state. */
export interface DrawingContext {
  /** A length typed for the next edge, or a rectangle's depth; "" when none. */
  readonly typed: string;
  readonly guides: number;
  /** The last guide asked for found no edge near the pointer. */
  readonly guideMissed: boolean;
  readonly plane: number | "fixed" | "unavailable" | undefined;
  readonly coverage: GuideCoverage | undefined;
}

/** What a tool's inputs give: something it can add, the problems that stop it, or nothing yet. */
type Outcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly problems: readonly string[] }
  | undefined;

/** A read a tool waits for before its first step. */
type Reading = { readonly status: "loading" | "ok" | "error" } | undefined;

/** What the guide reads of the builder: its step and what it has drawn and made so far. */
type BuilderState = Pick<
  Builder,
  | "stage"
  | "maker"
  | "replacing"
  | "corners"
  | "problems"
  | "contactSides"
  | "sharedSide"
  | "rectangle"
  | "placed"
  | "assembly"
  | "assemblySource"
  | "cancel"
  | "add"
> & {
  readonly built: Outcome;
  readonly assembled: { readonly ok: boolean } | undefined;
};

/** The guide of the tools that make a feature, and of adding a part to a building (J). */
export function builderGuide(builder: BuilderState, drawing: DrawingContext): ToolGuide {
  const { assembly, stage } = builder;
  const kind: ToolKind = assembly?.target === undefined ? "make" : "part";
  const verb = builder.replacing ? "Reshape" : "New";
  const name =
    kind === "part"
      ? "Add a building part"
      : assembly !== undefined
        ? `${verb} building part`
        : `${verb} ${makerLabel(builder.maker)}`;
  const base = {
    kind,
    name,
    notes: [],
    problems: [],
    fieldProblems: 0,
    clicks: "hold",
    actions: [],
    end: end(
      builder.replacing
        ? "Cancel the reshape"
        : kind === "part"
          ? "Cancel the building part"
          : `Cancel the ${name.toLowerCase()}`,
      builder.cancel,
    ),
    add: undefined,
  } as const;
  if (stage === "checking") return checkingGuide(builder, base);
  if (stage === "shaping") {
    const ready = assembly === undefined ? builder.built?.ok === true : builder.assembled?.ok;
    const point = isPointKind(builder.maker.kind);
    const fields = point ? "size" : builder.maker.kind === "area" ? "height" : "heights and roof";
    const fieldProblems =
      (builder.built?.ok === false ? builder.built.problems.length : 0) +
      (builder.assembled?.ok === false ? 1 : 0);
    return {
      ...base,
      step: "Step 2 of 2",
      where: "inspector",
      next: `Set the ${fields}`,
      keys: [...(ready ? [ENTER_ADDS] : []), ESC("cancel")],
      fieldProblems,
      add: ready ? () => void builder.add() : undefined,
    };
  }
  return { ...base, ...drawingStep(builder, drawing), clicks: "draw" };
}

/** The first step of adding a part: whether the building can take one. */
function checkingGuide(
  builder: BuilderState,
  base: Omit<ToolGuide, "step" | "where" | "next" | "keys">,
): ToolGuide {
  const source = builder.assemblySource;
  const step = "Checking the building";
  const back = { ...base.end, name: "Back to selection" };
  if (source === undefined || source.status === "loading") {
    const next = "Checking whether the building can take a part";
    return { ...base, step, where: "waiting", next, keys: [ESC("cancel")] };
  }
  if (source.status === "error") {
    const next = "Its stored geometry could not be read: try again";
    return { ...base, step, where: "inspector", next, keys: [ESC("cancel")], fieldProblems: 1 };
  }
  if (!source.data.ok) {
    const next = "This building cannot take a part: see why";
    return {
      ...base,
      step,
      where: "inspector",
      next,
      keys: [ESC("back")],
      fieldProblems: 1,
      end: back,
    };
  }
  // It can: the footprint opens with the next render.
  return { ...base, step, where: "waiting", next: "Opening the footprint", keys: [ESC("cancel")] };
}

/** What adding a part does with the building's stored shape, said while its footprint is drawn. */
export function assemblyNote(source: BuilderState["assemblySource"]): string | undefined {
  if (source?.status !== "ok" || !source.data.ok || !source.data.snapshot.main) return undefined;
  return source.data.movesTerrainIntersectionCurve
    ? "Its LoD 2 envelope and terrain intersection curve move to the first part"
    : "Its LoD 2 envelope becomes the first part";
}

/** The outline or the point, drawn in the 3D view. */
function drawingStep(
  builder: BuilderState,
  drawing: DrawingContext,
): Pick<ToolGuide, "step" | "where" | "next" | "keys" | "notes" | "problems"> {
  const { corners, rectangle } = builder;
  const count = corners.length;
  const problems = drawing.guideMissed
    ? [...builder.problems, "No facade or drawn edge near the pointer to guide by."]
    : builder.problems;
  if (isPointKind(builder.maker.kind)) {
    return {
      step: builder.placed > 0 ? `${builder.placed} placed` : "Step 1 of 2",
      where: "view",
      next: "Click the ground where it stands",
      keys: [ESC("stop")],
      notes: [],
      problems,
    };
  }
  const outline = builder.maker.kind === "building" ? "footprint" : "outline";
  const guides =
    drawing.guides > 0 ? ` · ${drawing.guides} guide${drawing.guides === 1 ? "" : "s"}` : "";
  const step = `Step 1 of 2 · ${rectangle ? "rectangular " : ""}${outline}, ${count} corner${count === 1 ? "" : "s"}${guides}`;
  const sharedSide = builder.sharedSide;
  const notes = [
    ...(count === 0 ? [assemblyNote(builder.assemblySource)].filter((n) => n !== undefined) : []),
    ...(sharedSide === undefined ? [] : [`Shared side with ${sharedSide.label}`]),
    ...planeNote(drawing),
  ];
  const typed = drawing.typed;
  const depth = rectangle && count === 2;
  const [next, keys]: [string, KeyHint[]] =
    typed !== ""
      ? depth
        ? [`Depth ${typed} m`, [{ keys: "Enter", does: "put the rectangle" }, ESC("clear")]]
        : [
            `Next edge ${typed} m`,
            [
              { keys: "Enter", does: "put the corner" },
              { keys: "P", does: "a guide that far away" },
              ESC("clear"),
            ],
          ]
      : depth
        ? [
            "Click or type the depth on the pointer’s side",
            [{ keys: "X", does: "draw freely" }, ESC("cancel")],
          ]
        : count === 1 && corners[0]?.side !== undefined
          ? [
              "Click again on the same edge to set the shared side",
              [{ keys: "⌫", does: "remove the corner" }, ESC("cancel")],
            ]
          : count === 0
            ? builder.contactSides.length > 0
              ? ["Click a part’s base edge to start a shared side", [ESC("cancel")]]
              : [
                  "Click the first corner",
                  [{ keys: "X", does: "rectangle" }, { keys: "P", does: "guide" }, ESC("cancel")],
                ]
            : count === 1
              ? [
                  "Click the next corner",
                  [
                    { keys: "Shift", does: "along the facade" },
                    { keys: "0–9", does: "length" },
                    { keys: "⌫", does: "remove the last" },
                    ESC("cancel"),
                  ],
                ]
              : [
                  "Click the next corner, or finish",
                  [
                    { keys: "Shift", does: "right angle" },
                    { keys: "Enter", does: "finish" },
                    { keys: "⌫", does: "remove the last" },
                    ESC("cancel"),
                  ],
                ];
  return { step, where: "view", next, keys, notes, problems };
}

const metres = (n: number) => `${n.toFixed(2)} m`;

/** The drawing plane once fixed, and what the guides lie on. */
function planeNote(drawing: DrawingContext): string[] {
  if (drawing.plane === undefined) return [];
  const plane =
    typeof drawing.plane === "number"
      ? `Drawing plane ${metres(drawing.plane)}`
      : drawing.plane === "fixed"
        ? "Drawing plane fixed"
        : "Drawing plane fixed · elevation unavailable";
  const guides =
    drawing.coverage === "terrain"
      ? " · Guides on terrain"
      : drawing.coverage === "mixed"
        ? " · Guides follow the terrain where available"
        : drawing.coverage === "plane"
          ? " · Guides on the drawing plane"
          : "";
  return [plane + guides];
}

/** A tool reading the selection before it can start: the read under way, or what stops it. */
function reading(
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

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The fields step of a tool that reshapes: problems stay by the fields, Enter adds when ready. */
function fieldsStep(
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

const quiet = { notes: [], problems: [], fieldProblems: 0, actions: [], add: undefined } as const;

/** A tool that reads the selection, then takes its fields in the inspector, previewing the result. */
function fieldsGuide(
  tool: {
    readonly read: Reading;
    readonly built: Outcome;
    readonly cancel: () => void;
    readonly add: () => Promise<void>;
  },
  words: { kind: ToolKind; name: string; step: string; next: string },
): ToolGuide {
  const base = {
    ...quiet,
    kind: words.kind,
    name: words.name,
    clicks: "hold",
    end: end(`Cancel the ${words.name.toLowerCase()}`, tool.cancel),
  } as const;
  const read = reading(tool.read, "its surfaces");
  if (read !== undefined) return { ...base, ...read, step: "Reading", keys: [ESC("cancel")] };
  return { ...base, step: words.step, ...fieldsStep(words.next, tool.built, tool.add) };
}

/** The roof correction (C): the roof's fields, with the new shape previewed. */
const roofGuide = (
  corrector: Pick<RoofCorrector, "cancel" | "add"> & {
    readonly part: Reading;
    readonly built: Outcome;
  },
) =>
  fieldsGuide(
    { ...corrector, read: corrector.part },
    {
      kind: "roof",
      name: "Roof correction",
      step: "Roof shape",
      next: "Set the roof and its heights",
    },
  );

/** The surface class: the new class of the selected surface, its building previewed. */
export const surfaceClassGuide = (
  classer: Pick<SurfaceClasser, "cancel" | "add"> & {
    readonly read: Reading;
    readonly built: Outcome;
  },
) =>
  fieldsGuide(classer, {
    kind: "surface-class",
    name: "Surface class change",
    step: "New class",
    next: "Choose the surface's new class",
  });

/** The split (S): a cut drawn across the footprint, then the two pieces' fields. */
export function splitGuide(
  splitter: Pick<Splitter, "cut" | "drawing" | "cancel" | "add"> & {
    readonly part: Reading;
    readonly pieces: Outcome;
    readonly built: Outcome;
  },
): ToolGuide {
  const base = {
    ...quiet,
    kind: "split",
    name: "Split",
    end: end("Cancel the split", splitter.cancel),
  } as const;
  const read = reading(splitter.part, "its surfaces");
  if (read !== undefined) {
    return { ...base, ...read, step: "Reading", keys: [ESC("cancel")], clicks: "hold" };
  }
  if (splitter.drawing) {
    return {
      ...base,
      step: `Step 1 of 2 · the cut, ${splitter.cut.length} of 2 points`,
      where: "view",
      next:
        splitter.cut.length === 0
          ? "Click outside the footprint on one side"
          : "Click outside the footprint on the other side",
      keys: [ESC("cancel")],
      clicks: "draw",
    };
  }
  if (splitter.pieces?.ok === false) {
    return {
      ...base,
      step: "Step 1 of 2 · the cut",
      where: "inspector",
      next: "Draw the cut again",
      keys: [ESC("cancel")],
      problems: splitter.pieces.problems,
      clicks: "hold",
    };
  }
  return {
    ...base,
    step: "Step 2 of 2 · the pieces",
    clicks: "hold",
    ...fieldsStep(
      "Choose the piece that keeps the object ID, and the roofs",
      splitter.built,
      splitter.add,
    ),
  };
}

/** The merge (M): the merged shape's fields. */
export function mergeGuide(
  merger: Pick<Merger, "cancel" | "add"> & { readonly parts: Reading; readonly built: Outcome },
): ToolGuide {
  const base = {
    ...quiet,
    kind: "merge",
    name: "Merge",
    clicks: "hold",
    end: end("Cancel the merge", merger.cancel),
  } as const;
  const read = reading(merger.parts, "their surfaces");
  if (read !== undefined) return { ...base, ...read, step: "Reading", keys: [ESC("cancel")] };
  return {
    ...base,
    step: "The merged shape",
    ...fieldsStep("Choose the one that continues, and the roof", merger.built, merger.add),
  };
}

/** The group (K): its name and members' roles, in the inspector. */
export function groupGuide(grouper: Pick<Grouper, "cancel">): ToolGuide {
  return {
    ...quiet,
    kind: "group",
    name: "Group",
    step: undefined,
    where: "inspector",
    next: "Make a new group of the selection, or add it to one",
    keys: [ESC("cancel")],
    fieldProblems: 0,
    clicks: "hold",
    end: end("Cancel the group", grouper.cancel),
  };
}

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

/** A point asked for by a panel or the heights tool. */
export function pointGuide(request: PointRequest, stop: () => void): ToolGuide {
  return {
    ...quiet,
    kind: "point",
    name: "Pick a point",
    step: undefined,
    where: "view",
    next: request.purpose,
    keys: [ESC("stop")],
    fieldProblems: 0,
    clicks: "point",
    end: end("Stop picking a point", stop),
  };
}

/** The tools that can be under way, one at a time. */
export interface Tools {
  readonly builder: Builder;
  readonly corrector: RoofCorrector;
  readonly classer: SurfaceClasser;
  readonly splitter: Splitter;
  readonly merger: Merger;
  readonly opener: Opener;
  readonly grouper: Grouper;
}

/**
 * The guide of the tool under way, if one is: in the order the inspector shows their panels,
 * so the guide always speaks of the panel in view.
 */
export function toolUnderWay(tools: Tools, drawing: DrawingContext): ToolGuide | undefined {
  const { builder, corrector, classer, splitter, merger, opener, grouper } = tools;
  if (builder.stage !== "idle") return builderGuide(builder, drawing);
  if (corrector.target !== undefined) return roofGuide(corrector);
  if (classer.target !== undefined) return surfaceClassGuide(classer);
  if (splitter.target !== undefined) return splitGuide(splitter);
  if (merger.targets.length > 0) return mergeGuide(merger);
  if (opener.target !== undefined) return openingsGuide(opener);
  if (grouper.members.length > 0) return groupGuide(grouper);
  return undefined;
}
