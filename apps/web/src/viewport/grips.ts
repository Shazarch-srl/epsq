/**
 * What the tool under way lets the 3D view drag: the heights of what it makes and the corners
 * it was drawn with. A grip and its field in the inspector set the same value, so a shape can
 * be dragged roughly and then typed exactly; every tool with a roof or an outline has them.
 */
import type { NewFeature } from "@epsq/core";
import { placeAtHeight, toCentimetre, type Vec2, type Vec3 } from "@epsq/geometry";
import type { Merger } from "../merge.tsx";
import type { Builder } from "../new-feature.tsx";
import { cornerField } from "../outline-corners.tsx";
import type { RoofCorrector } from "../roof-correction.tsx";
import type { Splitter } from "../split.tsx";
import type { ToolHistory } from "../tool-history.ts";
import { isPointKind, metresText, type RoofShape } from "../tool-inputs.ts";
import { metres } from "./sketch-labels.ts";

interface GripBase {
  readonly id: string;
  /** What it sets, as its field is labelled. */
  readonly name: string;
  /** Where it stands, in the database CRS. */
  readonly at: Vec3;
  /** The inspector field that sets the same value. */
  readonly field: string;
}

/** A height, dragged up and down. */
export interface HeightGrip extends GripBase {
  readonly kind: "height";
  readonly value: number;
  /** The heights the shape stays valid between. */
  readonly least: number;
  readonly most: number;
  readonly set: (value: string) => void;
}

/** A corner, dragged over the plane it was drawn on. */
export interface CornerGrip extends GripBase {
  readonly kind: "corner";
  /** The corners it moves among, itself included, and whether they close an outline. */
  readonly outline: readonly Vec3[];
  readonly index: number;
  readonly closed: boolean;
  /** Take the corner to an Earth-centred place. */
  readonly drop: (ecef: Vec3) => void;
}

export type Grip = HeightGrip | CornerGrip;

/** What the tool under way lets the view drag, its shape as built, and its undo steps. */
export interface Grips {
  readonly grips: readonly Grip[];
  /** The shape the grips are on, outlined while one is dragged. */
  readonly shapes: readonly NewFeature[];
  readonly history: ToolHistory;
}

/** Two heights of a roof stay this far apart (m), and the lowest this far above the ground. */
const APART = 0.1;

/** The height `metres` above the ground a grip is dragged to, within what its shape allows. */
export function draggedHeight(grip: HeightGrip, to: number): string {
  return metresText(Math.min(grip.most, Math.max(grip.least, toCentimetre(to))));
}

/** The grips of a roof: its height, or its eaves and ridge. */
export function roofGrips(roof: {
  /** What tells its grips and fields from another roof's in the same tool. */
  readonly side?: string;
  readonly shape: Pick<RoofShape, "roof" | "eaves" | "ridge">;
  readonly base: number;
  /** The shape as built, whose eaves and ridge the grips stand on. */
  readonly built: NewFeature | undefined;
  /** Where the grip of a flat roof stands, and the others while there is no shape. */
  readonly middle: Vec2;
  readonly set: (patch: Partial<RoofShape>) => void;
}): HeightGrip[] {
  const { shape, base, built, middle, set } = roof;
  const flat = shape.roof === "flat";
  const [eaves, ridge] = [Number(shape.eaves), Number(shape.ridge)];
  const grip = (
    part: "eaves" | "ridge",
    value: number,
    limits: { readonly least: number; readonly most: number },
  ): HeightGrip => ({
    kind: "height",
    id: `${part}${roof.side === undefined ? "" : `-${roof.side}`}`,
    name: part === "ridge" ? "Ridge height" : flat ? "Height" : "Eaves height",
    field:
      roof.side !== undefined
        ? `split-${part}-${roof.side}`
        : part === "ridge"
          ? "metres-ridge-height"
          : flat
            ? "metres-height"
            : "metres-eaves-height",
    value,
    // A flat roof is held at its middle: its edges may be shared with the piece beside it.
    at: (flat ? undefined : built && placeAtHeight(built, base + value)) ?? [
      ...middle,
      base + value,
    ],
    ...limits,
    set: (text) => set({ [part]: text }),
  });
  if (!(eaves > 0) || !Number.isFinite(base)) return [];
  if (flat) return [grip("eaves", eaves, { least: APART, most: Number.POSITIVE_INFINITY })];
  if (!(ridge > 0)) return [];
  return [
    // First, so that it is the one to take hold of where both stand at the same height.
    grip("ridge", ridge, { least: eaves + APART, most: Number.POSITIVE_INFINITY }),
    grip("eaves", eaves, { least: APART, most: Math.max(APART, ridge - APART) }),
  ];
}

/** The mean of an outline's corners in plan. */
const middleOf = (points: readonly (Vec2 | Vec3)[]): Vec2 => [
  points.reduce((sum, p) => sum + p[0], 0) / points.length,
  points.reduce((sum, p) => sum + p[1], 0) / points.length,
];

/** What the tools that make features let drag, once drawn: the outline's corners and heights. */
export function builderGrips(builder: Builder): Grips | undefined {
  const { stage, maker, corners, shape, setShape, built, history } = builder;
  const base = Number(shape.base);
  const first = corners[0];
  if (stage !== "shaping" || first === undefined || shape.base.trim() === "") return undefined;
  const feature = built?.ok === true ? built.feature : undefined;
  const shapes = feature === undefined ? [] : [feature];
  if (isPointKind(maker.kind)) {
    const height = Number(shape.height);
    if (!(height > 0)) return { grips: [], shapes, history };
    const top: HeightGrip = {
      kind: "height",
      id: "height",
      name: "Height",
      field: "metres-height",
      value: height,
      at: [first.crs[0], first.crs[1], base + height],
      least: APART,
      most: Number.POSITIVE_INFINITY,
      set: (text) => setShape({ height: text }),
    };
    return { grips: [top], shapes, history };
  }
  const outline = corners.map(({ crs }): Vec3 => [crs[0], crs[1], base]);
  // A shared side stands on the part beside it: its corners stay.
  const cornerGrips = corners.flatMap((corner, index): CornerGrip[] =>
    corner.side !== undefined
      ? []
      : [
          {
            kind: "corner",
            id: `corner-${index}`,
            name: `Corner ${index + 1}`,
            field: cornerField(index, "x"),
            at: outline[index] as Vec3,
            outline,
            index,
            closed: true,
            drop: (ecef) => builder.moveCorner(index, ecef),
          },
        ],
  );
  const roof =
    maker.kind === "building"
      ? roofGrips({ shape, base, built: feature, middle: middleOf(outline), set: setShape })
      : [];
  return { grips: [...roof, ...cornerGrips], shapes, history };
}

/** The roof correction's heights: its footprint stays. */
export function correctorGrips(corrector: RoofCorrector): Grips | undefined {
  const { part, shape, setShape, preview, history } = corrector;
  if (part?.status !== "ok") return undefined;
  const { footprint, baseHeight } = part.part;
  const middle = middleOf(footprint.points);
  return {
    grips: roofGrips({ shape, base: baseHeight, built: preview, middle, set: setShape }),
    shapes: preview === undefined ? [] : [preview],
    history,
  };
}

/** The merged shape's heights. */
export function mergerGrips(merger: Merger): Grips | undefined {
  const { parts, targets, continuing, shape, setShape, previews, history } = merger;
  if (parts?.status !== "ok") return undefined;
  const part = parts.parts[targets.findIndex((t) => t.objectid === continuing)];
  if (part === undefined) return undefined;
  const middle = middleOf(part.footprint.points);
  return {
    grips: roofGrips({ shape, base: part.baseHeight, built: previews[0], middle, set: setShape }),
    shapes: previews,
    history,
  };
}

/** The split's cut, whose two points move, and the heights of its two pieces. */
export function splitterGrips(splitter: Splitter): Grips | undefined {
  const { part, cut, pieces, roofs, continuing, previews, history } = splitter;
  if (part?.status !== "ok" || cut.length < 2) return undefined;
  const base = part.part.baseHeight;
  const outline = cut.map(({ crs }): Vec3 => [crs[0], crs[1], base]);
  const ends = outline.map(
    (at, index): CornerGrip => ({
      kind: "corner",
      id: `cut-${index}`,
      name: `Cut, point ${index + 1}`,
      field: "split-continuing",
      at,
      outline,
      index,
      closed: false,
      drop: (ecef) => splitter.movePoint(index, ecef),
    }),
  );
  const heights =
    pieces?.ok !== true
      ? []
      : (["left", "right"] as const).flatMap((side) =>
          roofGrips({
            side,
            shape: roofs[side],
            base,
            built: previews[side === continuing ? 0 : 1],
            middle: middleOf(pieces.pieces[side].points),
            set: (patch) => splitter.setRoof(side, patch),
          }),
        );
  return { grips: [...heights, ...ends], shapes: previews, history };
}

/** What the tool under way lets the view drag, if anything. */
export const gripsUnderWay = (tools: {
  readonly builder: Builder;
  readonly corrector: RoofCorrector;
  readonly merger: Merger;
  readonly splitter: Splitter;
}): Grips | undefined =>
  builderGrips(tools.builder) ??
  correctorGrips(tools.corrector) ??
  splitterGrips(tools.splitter) ??
  mergerGrips(tools.merger);

/** What a grip says beside it. */
export const gripText = (grip: Grip) =>
  grip.kind === "corner"
    ? grip.name
    : `${grip.name === "Height" ? "Height" : grip.name.replace(" height", "")} ${metres(grip.value)}`;
