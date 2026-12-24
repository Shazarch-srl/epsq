/**
 * The tool under way, described once for the 3D view and the tool bar (docs/ux/guidelines.md,
 * "Tools speak where the pointer is"): its name and step, what to do next and where, the keys
 * that help, its problems, what a click in the view does, and how it ends. Every tool is
 * described the same way, so every tool guides the same way.
 */
import { faceOf } from "@epsq/schema";
import type { Classer } from "../class-tool.tsx";
import type { Grouper } from "../group.tsx";
import type { Maker } from "../makers.ts";
import type { Merger } from "../merge.tsx";
import type { Builder } from "../new-feature.tsx";
import type { Opener } from "../openings.tsx";
import type { PointRequest } from "../reference-view.tsx";
import type { RoofCorrector } from "../roof-correction.tsx";
import type { Splitter } from "../split.tsx";
import type { ToolHistory } from "../tool-history.ts";
import { isPointKind } from "../tool-inputs.ts";
import {
  DRAG,
  ENTER_ADDS,
  ESC,
  end,
  fieldsStep,
  type KeyHint,
  type Outcome,
  quiet,
  type Reading,
  reading,
  type ToolGuide,
  type ToolKind,
  withHandles,
} from "./guide-parts.ts";
import { openingsGuide } from "./openings-guide.ts";
import type { GuideCoverage } from "./viewport.ts";

/** What a tool makes, in lower case: "tree or plant". */
export const makerLabel = (maker: Maker) => faceOf(maker.className).label.toLowerCase();

/** What the 3D view knows of the drawing under way, beside the builder's state. */
export interface DrawingContext {
  /** A length or coordinates typed for the next corner, or a rectangle's depth; "" when none. */
  readonly typed: string;
  readonly guides: number;
  /** The last guide asked for found no edge near the pointer. */
  readonly guideMissed: boolean;
  readonly plane: number | "fixed" | "unavailable" | undefined;
  readonly coverage: GuideCoverage | undefined;
}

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
  | "history"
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
    history: builder.history,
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
      keys: [DRAG, ...(ready ? [ENTER_ADDS] : []), ESC("cancel")],
      problems: builder.problems,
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

const NO_GUIDE = "No facade or drawn edge near the pointer to guide by.";

/** What is typed for the next corner of an outline or a cut, and what Enter does with it. */
function typedStep(typed: string, count: number): [string, KeyHint[]] {
  const [x, y] = typed.split(" ");
  const put: KeyHint = { keys: "Enter", does: "put the corner" };
  if (y !== undefined) return [`Corner at X ${x}, Y ${y || "…"}`, [put, ESC("clear")]];
  const coordinates: KeyHint = { keys: "Space", does: "then Y, for coordinates" };
  return count === 0
    ? [`Corner at X ${x}, then Y`, [coordinates, ESC("clear")]]
    : [
        `Next edge ${typed} m`,
        [put, { keys: "P", does: "a guide that far away" }, coordinates, ESC("clear")],
      ];
}

/** The outline or the point, drawn in the 3D view. */
function drawingStep(
  builder: BuilderState,
  drawing: DrawingContext,
): Pick<ToolGuide, "step" | "where" | "next" | "keys" | "notes" | "problems"> {
  const { corners, rectangle } = builder;
  const count = corners.length;
  const problems = drawing.guideMissed ? [...builder.problems, NO_GUIDE] : builder.problems;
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
        : typedStep(typed, count)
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
                  [
                    { keys: "X", does: "rectangle" },
                    { keys: "P", does: "guide" },
                    { keys: "0–9", does: "coordinates" },
                    ESC("cancel"),
                  ],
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

/** A tool that reads the selection, then takes its fields in the inspector, previewing the result. */
function fieldsGuide(
  tool: {
    readonly read: Reading;
    readonly built: Outcome;
    readonly history?: ToolHistory;
    /** Its heights have handles in the view. */
    readonly handles?: boolean;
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
    history: tool.history,
    end: end(`Cancel the ${words.name.toLowerCase()}`, tool.cancel),
  } as const;
  const read = reading(tool.read, "its surfaces");
  if (read !== undefined) return { ...base, ...read, step: "Reading", keys: [ESC("cancel")] };
  const step = fieldsStep(words.next, tool.built, tool.add);
  return { ...base, step: words.step, ...(tool.handles ? withHandles(step) : step) };
}

/** The roof correction (C): the roof's fields, with the new shape previewed. */
const roofGuide = (
  corrector: Pick<RoofCorrector, "history" | "cancel" | "add"> & {
    readonly part: Reading;
    readonly built: Outcome;
  },
) =>
  fieldsGuide(
    { ...corrector, read: corrector.part, handles: true },
    {
      kind: "roof",
      name: "Roof correction",
      step: "Roof shape",
      next: "Set the roof and its heights",
    },
  );

/** The class change: the new class of the selected surface or construction. */
export const classGuide = (
  classer: Pick<Classer, "cancel" | "add"> & {
    readonly read: Reading;
    readonly built: Outcome;
  },
) =>
  fieldsGuide(classer, {
    kind: "surface-class",
    name: "Class change",
    step: "New class",
    next: "Choose the new class",
  });

/** The split (S): a cut drawn across the footprint, then the two pieces' fields. */
export function splitGuide(
  splitter: Pick<Splitter, "cut" | "drawing" | "history" | "cancel" | "add"> & {
    readonly part: Reading;
    readonly pieces: Outcome;
    readonly built: Outcome;
  },
  drawing: DrawingContext,
): ToolGuide {
  const base = {
    ...quiet,
    kind: "split",
    name: "Split",
    history: splitter.history,
    end: end("Cancel the split", splitter.cancel),
  } as const;
  const read = reading(splitter.part, "its surfaces");
  if (read !== undefined) {
    return { ...base, ...read, step: "Reading", keys: [ESC("cancel")], clicks: "hold" };
  }
  if (splitter.drawing) {
    const count = splitter.cut.length;
    const [next, keys] =
      drawing.typed !== ""
        ? typedStep(drawing.typed, count)
        : count === 0
          ? [
              "Click outside the footprint on one side",
              [
                { keys: "P", does: "guide" },
                { keys: "0–9", does: "coordinates" },
              ],
            ]
          : [
              "Click outside the footprint on the other side",
              [
                { keys: "Shift", does: "along the facade" },
                { keys: "0–9", does: "length" },
                { keys: "⌫", does: "remove the point" },
              ],
            ];
    return {
      ...base,
      step: `Step 1 of 2 · the cut, ${count} of 2 points`,
      where: "view",
      next,
      keys: drawing.typed === "" ? [...keys, ESC("cancel")] : keys,
      notes: planeNote(drawing),
      problems: drawing.guideMissed ? [NO_GUIDE] : [],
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
    ...withHandles(
      fieldsStep(
        "Choose the piece that keeps the object ID, and the roofs",
        splitter.built,
        splitter.add,
      ),
    ),
  };
}

/** The merge (M): the merged shape's fields. */
export function mergeGuide(
  merger: Pick<Merger, "history" | "cancel" | "add"> & {
    readonly parts: Reading;
    readonly built: Outcome;
  },
): ToolGuide {
  const base = {
    ...quiet,
    kind: "merge",
    name: "Merge",
    history: merger.history,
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
  readonly classer: Classer;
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
  if (classer.target !== undefined) return classGuide(classer);
  if (splitter.target !== undefined) return splitGuide(splitter, drawing);
  if (merger.targets.length > 0) return mergeGuide(merger);
  if (opener.target !== undefined) return openingsGuide(opener);
  if (grouper.members.length > 0) return groupGuide(grouper);
  return undefined;
}
