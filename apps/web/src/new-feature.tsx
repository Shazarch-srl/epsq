/**
 * The flows that make new features (roadmap M2 and M4, guidelines rule 1 "class first"):
 * choose what to make from the tool catalogue (`makers.ts`), draw its outline or click where it
 * stands in the 3D view, give its sizes with a live preview, then add it to the open change set
 * as one `create-feature` operation (ADR-0012). Tools that place at a point keep placing until
 * Esc. The tools in `@epsq/geometry` name the classes; this file never does.
 */

import {
  collectCreations,
  collectMerges,
  collectReshapes,
  collectSplits,
  type NewFeature,
} from "@epsq/core";
import {
  areaProperty,
  buildArea,
  buildBuilding,
  buildMeshBatch,
  buildObject,
  buildTree,
  type Footprint,
  type FootprintProblem,
  isRectangle,
  type MeshBatch,
  squareUp,
  toFootprint,
  treeAttributes,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBeginActivity, useTrackActivity } from "./activity.tsx";
import { send, useResource } from "./api.ts";
import { type Command, shortcutLabel } from "./commands.tsx";
import { useEditing } from "./editing.tsx";
import { CityGmlName } from "./help.tsx";
import { MAKERS, type Maker, makerOf, presetsOf } from "./makers.ts";
import { PointPanel } from "./new-object.tsx";
import {
  DEFAULT_SHAPE,
  type Generator,
  isPointKind,
  objectShapeOf,
  type RoofType,
  readToolInputs,
  roofOf,
  type Shape,
  toolInputs,
  treeOf,
} from "./tool-inputs.ts";
import { Metres, RidgeChoice, ToolActions, ToolHeader, ToolProblems } from "./tool-parts.tsx";

/** A corner, or the point an object stands at: Earth-centred and in the database CRS. */
interface Corner {
  readonly ecef: Vec3;
  readonly crs: Vec3;
}

type Stage = "idle" | "drawing" | "shaping";

export interface Builder {
  readonly stage: Stage;
  /** The feature being made, or the one the tool just added to the change set. */
  readonly objectid: string;
  /** The tool under way, or the last one used. */
  readonly maker: Maker;
  /** A feature already in the change set is being reshaped: adding replaces it. */
  readonly replacing: boolean;
  readonly corners: readonly Corner[];
  /** Why the outline cannot be finished, or why a corner was not added. */
  readonly problems: readonly string[];
  readonly shape: Shape;
  readonly footprint: Footprint | undefined;
  readonly built:
    | { readonly ok: true; readonly feature: NewFeature }
    | { readonly ok: false; readonly problems: readonly string[] }
    | undefined;
  /** Features this run of a point tool has added so far. */
  readonly placed: number;
  /** Two corners give a side, and the next click or a typed depth the rectangle on it. */
  readonly rectangle: boolean;
  start(maker: Maker): void;
  /** Open the tool that made a feature of the change set on its inputs; false if it cannot. */
  reshape(objectid: string, className: string, generator: Generator | undefined): Promise<boolean>;
  addCorner(ecef: Vec3): void;
  undo(): void;
  finish(): void;
  cancel(): void;
  /** Draw the outline again, or click again where the object stands. */
  redraw(): void;
  /** Make a roughly rectangular footprint exactly rectangular, so every roof fits it. */
  squareCorners(): void;
  setRectangle(on: boolean): void;
  setShape(patch: Partial<Shape>): void;
  add(): Promise<boolean>;
}

/** A second click this close to the last corner (m) is a double click, not a corner. */
const SAME_CORNER = 0.01;

/** Points between the database CRS and Earth-centred coordinates, by the server (PostGIS). */
export async function transform(
  points: readonly Vec3[],
  to: "ecef" | "database",
  signal?: AbortSignal,
) {
  const sent = await send<{ points: Vec3[] }>("POST", "/transform", { to, points }, signal);
  return sent.ok ? sent.data.points : undefined;
}

const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

/** The feature the fields make, or what keeps them from making one. */
function build(
  maker: Maker,
  objectid: string,
  corners: readonly Corner[],
  footprint: Footprint | undefined,
  shape: Shape,
): Builder["built"] {
  const base = num(shape.base);
  if (!Number.isFinite(base))
    return { ok: false, problems: ["Enter the ground height in metres."] };
  if (maker.kind === "tree" || maker.kind === "object") {
    const point = corners[0];
    if (point === undefined) return undefined;
    const at: Vec3 = [point.crs[0], point.crs[1], base];
    return maker.kind === "tree"
      ? buildTree({ objectid, at, ...treeOf(shape) })
      : buildObject({ objectid, className: maker.className, at, shape: objectShapeOf(shape) });
  }
  if (footprint === undefined) return undefined;
  if (maker.kind === "area") {
    const made = buildArea({
      objectid,
      className: maker.className,
      outline: footprint,
      height: base,
      lod: shape.areaLod,
    });
    return made.ok ? made : { ok: false, problems: [made.problem] };
  }
  const made = buildBuilding({
    objectid,
    footprint,
    baseHeight: base,
    eavesHeight: num(shape.eaves),
    lod: shape.lod,
    roof: roofOf(shape),
  });
  return made.ok ? made : { ok: false, problems: made.problems.map((p) => p.message) };
}

/** The fields a tool starts with: its first preset, for tools that have presets. */
const startShape = (maker: Maker): Shape => ({ ...DEFAULT_SHAPE, ...presetsOf(maker)[0]?.fields });

/**
 * State and actions of the flow, shared by the 3D view and the inspector column. `onAdded`
 * hears of each feature added to the change set, by objectid.
 */
export function useBuilder(onAdded: (objectid: string) => void): Builder {
  const editing = useEditing();
  const track = useTrackActivity();
  const [stage, setStage] = useState<Stage>("idle");
  const [maker, setMaker] = useState<Maker>(MAKERS[0] as Maker);
  const [corners, setCornersState] = useState<Corner[]>([]);
  // Mirrors `corners` for the queued corner work, which runs outside a render.
  const cornersRef = useRef<Corner[]>([]);
  const setCorners = useCallback((next: Corner[]) => {
    cornersRef.current = next;
    setCornersState(next);
  }, []);
  const [problems, setProblems] = useState<string[]>([]);
  const [shape, setShapeState] = useState<Shape>(DEFAULT_SHAPE);
  const [objectid, setObjectid] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [placed, setPlaced] = useState(0);
  const [rectangle, setRectangleState] = useState(false);
  // Mirrors `rectangle` for the queued corner work, like `cornersRef`.
  const rectangleRef = useRef(false);
  // Corner work runs in order, so a fast click or key cannot overtake a corner being placed.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const drawingRun = useRef<AbortController>(undefined);
  useEffect(() => () => drawingRun.current?.abort(), []);

  const resetDrawing = () => {
    drawingRun.current?.abort();
    const next = new AbortController();
    drawingRun.current = next;
    queue.current = Promise.resolve();
    return next.signal;
  };
  const point = isPointKind(maker.kind);

  const checked = useMemo(
    () =>
      point || corners.length < 3
        ? undefined
        : toFootprint(corners.map((c): Vec2 => [c.crs[0], c.crs[1]])),
    [point, corners],
  );
  const footprint = checked?.ok ? checked.footprint : undefined;

  const built = useMemo(
    () => (stage === "shaping" ? build(maker, objectid, corners, footprint, shape) : undefined),
    [stage, maker, objectid, corners, footprint, shape],
  );

  const finishWith = useCallback((list: readonly Corner[]) => {
    const result = toFootprint(list.map((c): Vec2 => [c.crs[0], c.crs[1]]));
    if (!result.ok) {
      setProblems(result.problems.map(footprintMessage));
      return;
    }
    const lowest = Math.min(...list.map((c) => c.crs[2]));
    const rectangle = isRectangle(result.footprint.points);
    setShapeState((s) => ({
      ...s,
      base: lowest.toFixed(2),
      roof: rectangle || s.roof !== "hip" ? s.roof : "flat",
    }));
    setProblems([]);
    drawingRun.current?.abort();
    setStage("shaping");
  }, []);

  const newObjectid = () => setObjectid(`epsq-${crypto.randomUUID()}`);

  return {
    stage,
    objectid,
    maker,
    replacing,
    corners,
    problems,
    shape,
    footprint,
    built,
    placed,
    rectangle,
    start(next) {
      resetDrawing();
      setMaker(next);
      newObjectid();
      setReplacing(false);
      setCorners([]);
      setProblems([]);
      setPlaced(0);
      rectangleRef.current = false;
      setRectangleState(false);
      setShapeState(startShape(next));
      setStage("drawing");
    },
    async reshape(target, className, generator) {
      const read = readToolInputs(generator);
      const tool = read && makerOf(read.kind, className);
      if (read === undefined || tool === undefined) return false;
      const height = Number(read.shape.base);
      const crs = read.points.map(([x, y]): Vec3 => [x, y, height]);
      const signal = resetDrawing();
      const ecef = await track("Opening the draft geometry", () => transform(crs, "ecef", signal));
      if (signal.aborted || ecef === undefined) return false;
      setMaker(tool);
      setObjectid(target);
      setReplacing(true);
      setCorners(crs.map((c, i) => ({ crs: c, ecef: ecef[i] ?? [0, 0, 0] })));
      setShapeState(read.shape);
      setProblems([]);
      setStage("shaping");
      return true;
    },
    addCorner(ecef) {
      const signal = drawingRun.current?.signal;
      if (signal === undefined) return;
      queue.current = queue.current.then(async () => {
        if (signal.aborted) return;
        const list = cornersRef.current;
        const first = list[0];
        if (
          !point &&
          list.length >= 3 &&
          first !== undefined &&
          distance(first.ecef, ecef) < 1e-6
        ) {
          finishWith(list);
          return;
        }
        const last = list.at(-1);
        if (last !== undefined && distance(last.ecef, ecef) < SAME_CORNER) return;
        const [crs] =
          (await track(point ? "Placing the feature" : "Placing a corner", () =>
            transform([ecef], "database", signal),
          )) ?? [];
        if (signal.aborted) return;
        if (crs === undefined) {
          setProblems(["Could not place the point: the EPSq server did not answer. Try again."]);
          return;
        }
        setProblems([]);
        if (!point) {
          const next = [...cornersRef.current, { ecef, crs }];
          setCorners(next);
          if (rectangleRef.current && next.length === 4) finishWith(next);
          return;
        }
        // A tree or an object stands where it was clicked; its sizes come next.
        setCorners([{ ecef, crs }]);
        setShapeState((s) => ({ ...s, base: crs[2].toFixed(2) }));
        drawingRun.current?.abort();
        setStage("shaping");
      });
    },
    undo() {
      const signal = drawingRun.current?.signal;
      queue.current = queue.current.then(() => {
        if (signal?.aborted) return;
        setCorners(cornersRef.current.slice(0, -1));
        setProblems([]);
      });
    },
    finish() {
      const signal = drawingRun.current?.signal;
      // After the corners still being placed, so Enter right after a click counts that click.
      queue.current = queue.current.then(() => {
        if (signal?.aborted) return;
        if (point) {
          setProblems(["Click the ground where it stands."]);
          return;
        }
        if (cornersRef.current.length < 3) {
          setProblems(["Put down at least 3 corners first."]);
          return;
        }
        finishWith(cornersRef.current);
      });
    },
    cancel() {
      drawingRun.current?.abort();
      setStage("idle");
      setCorners([]);
      setProblems([]);
    },
    redraw() {
      resetDrawing();
      setStage("drawing");
      setCorners([]);
      setProblems([]);
    },
    squareCorners() {
      const list = cornersRef.current;
      const squared = squareUp(list.map((c): Vec2 => [c.crs[0], c.crs[1]]));
      if (squared === undefined) return;
      // Earth-centred corners only close a drawing in progress; this comes after, so they stay.
      setCorners(
        list.map((c, i) => {
          const [x, y] = squared[i] ?? [c.crs[0], c.crs[1]];
          return { ecef: c.ecef, crs: [x, y, c.crs[2]] };
        }),
      );
    },
    setRectangle(on) {
      rectangleRef.current = on;
      setRectangleState(on);
    },
    setShape(patch) {
      setShapeState((s) => ({ ...s, ...patch }));
    },
    async add() {
      const points = point
        ? corners.slice(0, 1).map((c): Vec2 => [c.crs[0], c.crs[1]])
        : footprint?.points;
      if (built?.ok !== true || points === undefined) return false;
      if (!(await editing.createFeature(built.feature, toolInputs(maker.kind, points, shape)))) {
        return false;
      }
      // A tree's sizes are also its attributes, so they read in the inspector and the export.
      if (maker.kind === "tree") {
        const tree = { objectid, at: [0, 0, 0] as Vec3, ...treeOf(shape) };
        for (const [name, value] of treeAttributes(tree)) {
          await editing.setProperty([objectid], name, [value]);
        }
      }
      onAdded(objectid);
      if (point && !replacing) {
        // Keep placing with the same sizes: a row of trees or bollards is many clicks.
        resetDrawing();
        setCorners([]);
        newObjectid();
        setPlaced((n) => n + 1);
        setStage("drawing");
      } else {
        setStage("idle");
      }
      return true;
    },
  };
}

function footprintMessage(problem: FootprintProblem): string {
  return problem.code === "self-intersection"
    ? `${problem.message} Undo corners until the outline no longer crosses itself.`
    : problem.message;
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Meshes of shapes that are not in the database yet: features created or reshaped in the open
 * change set and the one being shaped. Their corners go to Earth-centred coordinates on the
 * server, a moment after the last change.
 */
export function useDrafts(previews: readonly NewFeature[]) {
  const begin = useBeginActivity();
  const { open } = useEditing();
  const live = open?.changeSet.status === "draft" || open?.changeSet.status === "validated";
  const trees = useMemo(() => {
    // A feature being reshaped or split is drawn as its preview only.
    const shown = new Set(previews.map((p) => p.objectid));
    const operations = live ? open.changeSet.operations : [];
    const splits = [...collectSplits(operations).values()].filter(
      (s) => !shown.has(s.feature.objectid),
    );
    const created = [
      ...collectCreations(operations).values(),
      ...collectReshapes(operations).values(),
      ...splits.flatMap((s) => [s.feature, ...s.pieces]),
      ...[...collectMerges(operations).values()].map((m) => m.feature),
    ].filter((c) => !shown.has(c.objectid));
    return [...created, ...previews];
  }, [live, open, previews]);
  const [batch, setBatch] = useState<MeshBatch>();
  const [failed, setFailed] = useState<typeof trees>();
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setFailed(undefined);
    setAttempt((n) => n + 1);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry prepares the same trees.
  useEffect(() => {
    if (trees.length === 0) {
      setBatch(undefined);
      return;
    }
    const controller = new AbortController();
    const end = begin(previews.length > 0 ? "Preparing the preview" : "Loading draft geometry");
    const timer = setTimeout(async () => {
      try {
        const surfaces = trees.flatMap((tree, feature) =>
          drawnSurfaces(tree).map((s) => ({ ...s, feature })),
        );
        const points = surfaces.flatMap((s) => s.polygon.exterior);
        const ecef = points.length === 0 ? [] : await transform(points, "ecef", controller.signal);
        if (controller.signal.aborted) return;
        if (ecef === undefined || ecef.length !== points.length) {
          setFailed(trees);
          return;
        }
        let next = 0;
        const placed = surfaces.map((s) => ({
          ...s,
          polygon: { exterior: s.polygon.exterior.map(() => ecef[next++] as Vec3) },
        }));
        const features = trees.map((t, i) => ({
          id: -(i + 1),
          objectid: t.objectid,
          className: t.className,
        }));
        setBatch(buildMeshBatch(ecef[0] ?? [0, 0, 0], features, placed));
        setFailed(undefined);
      } catch {
        if (!controller.signal.aborted) setFailed(trees);
      } finally {
        end();
      }
    }, 120);
    return () => {
      controller.abort();
      clearTimeout(timer);
      end();
    };
  }, [trees, begin, previews.length, attempt]);

  const drawn = useMemo(() => {
    const objectids = new Set<string>();
    for (const featureIndex of new Set(batch?.featureIndex)) {
      const feature = batch?.features[featureIndex];
      if (feature !== undefined) objectids.add(feature.objectid);
    }
    return objectids;
  }, [batch]);
  const visible = useMemo(() => {
    const shown = new Set<string>();
    if (batch === undefined || trees.length === 0) return { batch: undefined, shown };
    const wanted = new Set(trees.map((tree) => tree.objectid));
    const visibleFeatures = batch.features.map((feature) => wanted.has(feature.objectid));
    for (const objectid of drawn) {
      if (wanted.has(objectid)) shown.add(objectid);
    }
    // Keep the previous meshes during a refresh, except drafts that were just cancelled or removed.
    const visibleBatch = visibleFeatures.every(Boolean)
      ? batch
      : {
          ...batch,
          indices: batch.indices.filter((i) => visibleFeatures[batch.featureIndex[i] as number]),
        };
    return { batch: visibleBatch, shown };
  }, [batch, drawn, trees]);
  return { ...visible, failed: failed === trees, retry };
}

/** The middle of a created feature's extent on the map, in the database CRS. */
export function planCenter(tree: NewFeature): readonly [number, number] | undefined {
  const points = drawnSurfaces(tree).flatMap((s) => s.polygon.exterior);
  if (points.length === 0) return undefined;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/** The polygons to draw for a tree: its parts' surfaces, or its own geometry when it has none. */
function drawnSurfaces(
  tree: NewFeature,
): { className: string; polygon: { exterior: readonly Vec3[] } }[] {
  const parts = tree.children.flatMap((c) => drawnSurfaces(c.feature));
  if (parts.length > 0) return parts;
  return tree.geometries.flatMap((g) =>
    g.geometry.polygons.map((p) => ({
      className: tree.className,
      polygon: { exterior: p.exterior },
    })),
  );
}

export const ROOFS: readonly {
  readonly type: RoofType;
  readonly label: string;
  readonly hint: string;
}[] = [
  { type: "flat", label: "Flat", hint: "One level roof at the given height." },
  { type: "shed", label: "Shed", hint: "One slope, low along the longest wall." },
  { type: "gable", label: "Gable", hint: "Two slopes meeting at a ridge." },
  { type: "hip", label: "Hip", hint: "Four slopes; a pyramid over a square." },
];

/** The flow's panel in the inspector column while a feature is drawn or shaped. */
export function NewFeaturePanel(props: { readonly builder: Builder }) {
  const { builder } = props;
  if (builder.stage === "idle") return null;
  switch (builder.maker.kind) {
    case "building":
      return <NewBuildingPanel builder={builder} />;
    case "area":
      return <NewAreaPanel builder={builder} />;
    default:
      return <PointPanel builder={builder} />;
  }
}

/** X: draw a rectangle from a side, or draw freely again; only before the third corner. */
export function rectangleToggle(builder: Builder): Command {
  return {
    name: builder.rectangle ? "Draw freely" : "Draw a rectangle",
    key: "x",
    unavailable:
      builder.corners.length > 2 ? "A rectangle starts from its first two corners." : undefined,
    run: () => builder.setRectangle(!builder.rectangle),
  };
}

/** The outline step of the outline tools: what to click, and how to finish. */
function OutlineStep(props: { readonly builder: Builder; readonly outline: string }) {
  const { builder } = props;
  const rectangle = rectangleToggle(builder);
  return (
    <>
      <p className="muted">
        Click the corners of the {props.outline} on the ground, in order; they snap to the corners
        and facades of nearby buildings, and with Shift the first edge runs along the nearest
        facade. For a rectangle, two corners give a side and a click or a typed depth the rest. P
        adds a guide along the facade at the pointer, or parallel to it after a typed distance;
        corners snap to guides. The bar over the 3D view shows each step and its keys.
      </p>
      <label className="checkbox" title={rectangle.unavailable}>
        <input
          type="checkbox"
          checked={builder.rectangle}
          disabled={rectangle.unavailable !== undefined}
          aria-keyshortcuts="X"
          onChange={rectangle.run}
        />
        Rectangle <kbd className="shortcut">{shortcutLabel(rectangle)}</kbd>
      </label>
      <div className="editor-actions">
        <button
          type="button"
          className="button primary"
          disabled={builder.corners.length < 3}
          onClick={builder.finish}
        >
          Finish {props.outline}
        </button>
        <button
          type="button"
          className="button"
          disabled={builder.corners.length === 0}
          onClick={builder.undo}
        >
          Remove last corner
        </button>
        <button type="button" className="link-button" onClick={builder.cancel}>
          Cancel
        </button>
      </div>
    </>
  );
}

function NewBuildingPanel(props: { readonly builder: Builder }) {
  const { builder } = props;
  const { stage, shape, footprint } = builder;
  const rectangle = footprint !== undefined && isRectangle(footprint.points);
  const squarable =
    !rectangle && squareUp(builder.corners.map((c): Vec2 => [c.crs[0], c.crs[1]])) !== undefined;
  const roofProblem = (type: RoofType) =>
    type === "flat"
      ? undefined
      : shape.lod === 1
        ? "LoD 1 buildings are blocks with flat roofs."
        : type === "hip" && !rectangle
          ? "A hip roof needs a rectangular footprint."
          : undefined;

  return (
    <section className="new-building" aria-labelledby="new-building-title">
      <ToolHeader
        id="new-building-title"
        className={builder.maker.className}
        replacing={builder.replacing}
        step={stage === "drawing" ? "Step 1 of 2 · Footprint" : "Step 2 of 2 · Height and roof"}
      />
      {stage === "drawing" ? (
        <OutlineStep builder={builder} outline="footprint" />
      ) : (
        <form
          className="fields"
          aria-label="Height and roof"
          onSubmit={(event) => {
            event.preventDefault();
            void builder.add();
          }}
        >
          {footprint !== undefined && (
            <p className="muted">
              Footprint {footprint.area.toFixed(1)} m² · {footprint.points.length} corners
              {rectangle ? " · rectangular" : ""}
            </p>
          )}
          {squarable && (
            <p className="muted">
              Nearly rectangular.{" "}
              <button type="button" className="link-button" onClick={builder.squareCorners}>
                Square the corners
              </button>{" "}
              to allow a hip roof.
            </p>
          )}
          <fieldset className="value-fields">
            <legend>Level of detail</legend>
            {([2, 1] as const).map((lod) => (
              <label key={lod} className="checkbox">
                <input
                  type="radio"
                  name="lod"
                  checked={shape.lod === lod}
                  onChange={() => builder.setShape({ lod, ...(lod === 1 ? { roof: "flat" } : {}) })}
                />
                {lod === 2 ? "LoD 2 · walls and roof surfaces" : "LoD 1 · a block"}
              </label>
            ))}
          </fieldset>
          <fieldset className="value-fields">
            <legend>Roof</legend>
            {ROOFS.map((roof) => {
              const problem = roofProblem(roof.type);
              return (
                <label key={roof.type} className="checkbox" title={problem ?? roof.hint}>
                  <input
                    type="radio"
                    name="roof"
                    checked={shape.roof === roof.type}
                    disabled={problem !== undefined}
                    onChange={() => builder.setShape({ roof: roof.type })}
                  />
                  {roof.label}
                  <span className="muted"> · {problem ?? roof.hint}</span>
                </label>
              );
            })}
          </fieldset>
          <Metres
            label="Ground height"
            hint="Height of the terrain under the building."
            value={shape.base}
            onChange={(base) => builder.setShape({ base })}
          />
          <Metres
            label={shape.roof === "flat" ? "Height" : "Eaves height"}
            hint="Above the ground."
            value={shape.eaves}
            onChange={(eaves) => builder.setShape({ eaves })}
          />
          {shape.roof !== "flat" && (
            <Metres
              label="Ridge height"
              hint="Above the ground; higher than the eaves."
              value={shape.ridge}
              onChange={(ridge) => builder.setShape({ ridge })}
            />
          )}
          {shape.roof === "gable" && (
            <RidgeChoice
              across={shape.ridgeAcross}
              onChange={(ridgeAcross) => builder.setShape({ ridgeAcross })}
            />
          )}
          <ToolProblems problems={builder.built?.ok === false ? builder.built.problems : []} />
          <ToolActions
            replacing={builder.replacing}
            ready={builder.built?.ok === true}
            onCancel={builder.cancel}
          >
            <button type="button" className="button" onClick={builder.redraw}>
              Redraw footprint
            </button>
          </ToolActions>
        </form>
      )}
    </section>
  );
}

/** The area flow: the outline, then the height of the flat area and, nested, its LoD. */
function NewAreaPanel(props: { readonly builder: Builder }) {
  const { builder } = props;
  const { stage, shape, footprint, maker } = builder;
  const properties = useResource<{ readonly name: string }[]>(
    `/registry/classes/${encodeURIComponent(maker.className)}/properties`,
    "Loading property definitions",
  );
  // The LoDs the class can hold a multi-surface in, as the registry says: spaces such as
  // water have LoD 0, thematic surfaces such as land use LoD 1 to 3 (OGC 20-010 §6.4).
  const lods = ([0, 1, 2, 3] as const).filter(
    (lod) =>
      properties?.status === "ok" && properties.data.some((p) => p.name === areaProperty(lod)),
  );
  const lowest = lods[0];
  const { setShape } = builder;
  const fits = lods.includes(shape.areaLod);
  // An area starts at the lowest LoD its class has.
  useEffect(() => {
    if (lowest !== undefined && !fits) setShape({ areaLod: lowest });
  }, [lowest, fits, setShape]);

  return (
    <section className="new-building" aria-labelledby="new-area-title">
      <ToolHeader
        id="new-area-title"
        className={maker.className}
        replacing={builder.replacing}
        step={stage === "drawing" ? "Step 1 of 2 · Outline" : "Step 2 of 2 · Height"}
      />
      {stage === "drawing" ? (
        <OutlineStep builder={builder} outline="outline" />
      ) : (
        <form
          className="fields"
          aria-label="Height"
          onSubmit={(event) => {
            event.preventDefault();
            void builder.add();
          }}
        >
          {footprint !== undefined && (
            <p className="muted">
              Area {footprint.area.toFixed(1)} m² · {footprint.points.length} corners · one flat
              surface
            </p>
          )}
          <Metres
            label="Height"
            hint="Of the flat area; the lowest corner by default."
            value={shape.base}
            onChange={(base) => setShape({ base })}
          />
          <details className="inspector-more">
            <summary>Level of detail · LoD {shape.areaLod}</summary>
            <fieldset className="value-fields">
              <legend className="visually-hidden">Level of detail</legend>
              {lods.length === 0 && <p className="muted">Reading the class from the registry…</p>}
              {lods.map((lod) => (
                <label key={lod} className="checkbox">
                  <input
                    type="radio"
                    name="area-lod"
                    checked={shape.areaLod === lod}
                    onChange={() => setShape({ areaLod: lod })}
                  />
                  LoD {lod} <CityGmlName name={areaProperty(lod)} />
                </label>
              ))}
            </fieldset>
          </details>
          <ToolProblems problems={builder.built?.ok === false ? builder.built.problems : []} />
          <ToolActions
            replacing={builder.replacing}
            ready={builder.built?.ok === true && fits}
            onCancel={builder.cancel}
          >
            <button type="button" className="button" onClick={builder.redraw}>
              Redraw outline
            </button>
          </ToolActions>
        </form>
      )}
    </section>
  );
}
