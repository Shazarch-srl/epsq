/**
 * The colours of the model's and the drafts' surfaces (docs/ux/guidelines.md, "Selection"):
 * walls and roofs in their own tones, openings in theirs (ADR-0016); the selection, what the
 * pointer would select and findings as tints over them, so the form stays readable.
 */
import type { MeshBatch } from "@epsq/geometry";
import { faceOf } from "@epsq/schema";
import * as THREE from "three";
import type { FeatureRange } from "./feature-ranges.ts";
import type { MarkSeverity } from "./viewport.ts";
import type { Palette } from "./viewport-palette.ts";

/** How much of a marked feature's colour is its severity colour; the rest stays shaded form. */
const MARK_MIX = 0.7;
/** How far selection and hover tint a feature: enough to see, not enough to hide its form. */
const SELECT_MIX = 0.75;
const HOVER_MIX = 0.4;
/** Hover inside the selection: its own colour, strong enough to tell apart, form still read. */
const HOVER_SELECTED_MIX = 0.85;
/** Faces whose normal is closer to up than this read as roofs; it is a look, not a class. */
const ROOF_COSINE = 0.35;

/** What is highlighted in the model, by FEATURE id. */
export interface Highlight {
  readonly selected: number | undefined;
  readonly group: ReadonlySet<number>;
  readonly hovered: number | undefined;
  readonly marked: ReadonlyMap<number, MarkSeverity>;
}

/** How a feature is painted: selected, what the pointer would select, marked by a finding. */
export interface PaintState {
  readonly sel: boolean;
  readonly hov: boolean;
  readonly mark?: MarkSeverity;
}

/**
 * The states of the tree of features from batch index `root`, by batch index: each feature
 * inherits its container's state; containers come first.
 */
export function paintStates(
  features: MeshBatch["features"],
  root: number,
  highlight: Highlight,
): Map<number, PaintState> {
  const { selected, group, hovered, marked } = highlight;
  const state = new Map<number, PaintState>();
  for (let i = root; i < features.length; i++) {
    const f = features[i];
    if (f === undefined || (i > root && f.parent === undefined)) break;
    const up = f.parent === undefined ? undefined : state.get(f.parent);
    const mark = marked.get(f.id) ?? up?.mark;
    state.set(i, {
      sel: f.id === selected || group.has(f.id) || up?.sel === true,
      // Hovering the selection itself adds nothing; hovering inside it shows where a click goes.
      hov: (f.id === hovered && hovered !== selected) || up?.hov === true,
      ...(mark === undefined ? {} : { mark }),
    });
  }
  return state;
}

/** The tint over a surface's base colour for its feature's state, and how far it goes. */
export function tintOf(
  state: PaintState | undefined,
  palette: Palette,
): readonly [THREE.Color, number] | undefined {
  if (state?.sel) {
    return state.hov
      ? [palette.hoverSelected, HOVER_SELECTED_MIX]
      : [palette.selection, SELECT_MIX];
  }
  if (state?.hov) return [palette.hover, HOVER_MIX];
  if (state?.mark !== undefined) return [palette[state.mark], MARK_MIX];
  return undefined;
}

/**
 * Paint into `colors` the vertices `range` of the top-level feature at batch index `root`,
 * surface by surface: the base colour, tinted as its feature's state says.
 */
export function paintFeature(options: {
  readonly batch: MeshBatch;
  readonly root: number;
  readonly range: FeatureRange;
  readonly base: Float32Array;
  readonly colors: Float32Array;
  readonly highlight: Highlight;
  readonly palette: Palette;
}): void {
  const { batch, root, range, base, colors, palette } = options;
  const state = paintStates(batch.features, root, options.highlight);
  const mixed = new THREE.Color();
  for (let v = range.start; v < range.start + range.count; v++) {
    const i = v * 3;
    const tint = tintOf(state.get(batch.featureIndex[v] ?? root), palette);
    if (tint === undefined) colors.set(base.subarray(i, i + 3), i);
    else {
      mixed.fromArray(base, i).lerp(tint[0], tint[1]);
      colors.set([mixed.r, mixed.g, mixed.b], i);
    }
  }
}

/** Per vertex, walls and roofs in their own tones by which way each face points; openings in theirs. */
export function baseColorsOf(
  batch: MeshBatch,
  up: THREE.Vector3,
  palette: Palette,
): Float32Array<ArrayBuffer> {
  const { normals } = batch;
  const out = new Float32Array(normals.length);
  const n = new THREE.Vector3();
  const openings = openingClasses(batch);
  for (let i = 0; i < normals.length; i += 3) {
    n.set(normals[i] ?? 0, normals[i + 1] ?? 0, normals[i + 2] ?? 0);
    const c = openings[batch.classIndex[i / 3] ?? 0]
      ? palette.opening
      : n.dot(up) > ROOF_COSINE
        ? palette.roof
        : palette.surface;
    out.set([c.r, c.g, c.b], i);
  }
  return out;
}

/** Per feature of the drafts, whether it is the one selected or directly inside it. */
export function selectedDrafts(
  features: MeshBatch["features"],
  selected: string | undefined,
): boolean[] {
  return features.map(
    (feature, i, all) =>
      feature.objectid === selected ||
      (feature.parent !== undefined &&
        feature.parent < i &&
        all[feature.parent]?.objectid === selected),
  );
}

/**
 * Paint into `colors` every draft in the draft colour, the one selected (by objectid) and what
 * it holds in the selection colour; openings keep their tone, the walls around them show it.
 */
export function paintDrafts(
  colors: Float32Array,
  drafts: MeshBatch,
  selected: string | undefined,
  palette: Palette,
): void {
  const highlighted = selectedDrafts(drafts.features, selected);
  const openings = openingClasses(drafts);
  drafts.featureIndex.forEach((index, vertex) => {
    const color = openings[drafts.classIndex[vertex] ?? 0]
      ? palette.opening
      : highlighted[index]
        ? palette.selection
        : palette.draft;
    colors.set([color.r, color.g, color.b], vertex * 3);
  });
}

/** Marks by FEATURE id for the features of a batch. */
export function markedIn(
  batch: Pick<MeshBatch, "features">,
  marks: ReadonlyMap<string, MarkSeverity>,
): Map<number, MarkSeverity> {
  const out = new Map<number, MarkSeverity>();
  if (marks.size === 0) return out;
  for (const feature of batch.features) {
    const mark = marks.get(feature.objectid);
    if (mark !== undefined) out.set(feature.id, mark);
  }
  return out;
}

/** Per class of the batch, whether it is shown as an opening. */
const openingClasses = (batch: MeshBatch) =>
  batch.classes.map((className) => faceOf(className).tone === "opening");
