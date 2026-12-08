/**
 * The flows that make new features (roadmap M2 and M4, guidelines rule 1 "class first"):
 * choose what to make from the tool catalogue (`makers.ts`), draw its outline or click where it
 * stands in the 3D view, give its sizes with a live preview, then add it to the open change set
 * as one `create-feature` operation (ADR-0012). Tools that place at a point keep placing until
 * Esc. The tools in `@epsq/geometry` name the classes; this file never does.
 */

import {
  ADD_BUILDING_PARTS,
  collectBuildingParts,
  collectCreations,
  collectMerges,
  collectReshapes,
  collectSplits,
  type NewFeature,
} from "@epsq/core";
import {
  areaProperty,
  assembleBuilding,
  BUILDING_PART_CLASS,
  type BuildingPartsSource,
  buildArea,
  buildBuilding,
  buildBuildingPart,
  buildMeshBatch,
  buildObject,
  buildTree,
  extendBuilding,
  FILLING_PROPERTY,
  type Footprint,
  type FootprintProblem,
  isRectangle,
  type MeshBatch,
  type Polygon,
  snapBuildingPartCorner,
  squareUp,
  toFootprint,
  treeAttributes,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBeginActivity, useTrackActivity } from "./activity.tsx";
import { type Resource, send, useResource } from "./api.ts";
import type { GroundReading } from "./api-types.ts";
import { type Command, shortcutLabel } from "./commands.tsx";
import { useEditing } from "./editing.tsx";
import { CityGmlName, Term } from "./help.tsx";
import { MAKERS, type Maker, makerOf, presetsOf } from "./makers.ts";
import { PointPanel } from "./new-object.tsx";
import {
  DEFAULT_SHAPE,
  type Generator,
  isPointKind,
  objectShapeOf,
  type RoofType,
  readBuildingAssemblyInputs,
  readToolInputs,
  roofOf,
  type Shape,
  toolInputs,
  treeOf,
} from "./tool-inputs.ts";
import {
  GroundNote,
  Metres,
  RidgeChoice,
  ToolActions,
  ToolHeader,
  ToolProblems,
} from "./tool-parts.tsx";

/** A corner, or the point an object stands at: Earth-centred and in the database CRS. */
interface Corner {
  readonly ecef: Vec3;
  readonly crs: Vec3;
}

type Stage = "idle" | "drawing" | "shaping";

interface AssemblyTarget {
  readonly id: number;
  readonly objectid: string;
}

interface Assembly {
  readonly root: string;
  readonly target?: AssemblyTarget;
  readonly parts: readonly NewFeature[];
  readonly virtual: boolean;
}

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
  /**
   * The terrain's heights along the outline or at the point, when a terrain layer covers it
   * (ADR-0021): its lowest is the ground suggested, and using it cites the layer's source.
   */
  readonly ground: GroundReading | undefined;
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
  startExtension(target: AssemblyTarget): void;
  readonly assembly: Assembly | undefined;
  readonly assemblySource: Resource<BuildingPartsSource> | undefined;
  readonly assembled: ReturnType<typeof assembleBuilding> | undefined;
  readonly stagedPreview: NewFeature | undefined;
  stagePart(): void;
  setVirtual(virtual: boolean): void;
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
  part: boolean,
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
  const input = {
    objectid,
    footprint,
    baseHeight: base,
    eavesHeight: num(shape.eaves),
    roof: roofOf(shape),
  };
  if (
    !Number.isFinite(input.eavesHeight) ||
    (input.roof.type !== "flat" && !Number.isFinite(input.roof.ridgeHeight))
  ) {
    return { ok: false, problems: ["Enter the roof heights in metres."] };
  }
  const made = part ? buildBuildingPart(input) : buildBuilding({ ...input, lod: shape.lod });
  return made.ok ? made : { ok: false, problems: made.problems.map((p) => p.message) };
}

/** The fields a tool starts with: its first preset, for tools that have presets. */
const startShape = (maker: Maker): Shape => ({ ...DEFAULT_SHAPE, ...presetsOf(maker)[0]?.fields });

/**
 * State and actions of the flow, shared by the 3D view and the inspector column. `onAdded`
 * hears of each feature added to the change set, by objectid.
 */
export function useBuilder(
  onAdded: (objectid: string) => void,
  onExtended: (id: number) => void,
): Builder {
  const editing = useEditing();
  const track = useTrackActivity();
  const [assembly, setAssembly] = useState<Assembly>();
  const target = assembly?.target;
  const assemblySource = useResource<BuildingPartsSource>(
    target === undefined ? null : `/features/${target.id}/building-parts`,
    "Reading the building’s parts",
  );
  const snapshot =
    assemblySource?.status === "ok" &&
    assemblySource.data.ok &&
    assemblySource.data.snapshot.version === target?.id
      ? assemblySource.data.snapshot
      : undefined;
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
  const [ground, setGround] = useState<GroundReading>();
  const groundRun = useRef(0);
  /** The terrain under what was drawn: suggests the ground, unless no layer covers it. */
  const readGround = useCallback(
    async (points: readonly Vec2[]) => {
      const run = ++groundRun.current;
      setGround(undefined);
      const sent = await track("Reading the ground from the terrain", () =>
        send<GroundReading | null>("POST", "/terrains/ground", { points }),
      );
      if (run !== groundRun.current || !sent.ok || sent.data === null) return;
      const reading = sent.data;
      setGround(reading);
      setShapeState((s) => ({ ...s, base: reading.lowest.toFixed(2) }));
    },
    [track],
  );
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
    groundRun.current++;
    setGround(undefined);
    drawingRun.current?.abort();
    const next = new AbortController();
    drawingRun.current = next;
    queue.current = Promise.resolve();
    return next.signal;
  };
  const point = isPointKind(maker.kind);

  const partMode = assembly !== undefined;
  const neighbours = useMemo(
    () => [...(snapshot?.members.map((m) => m.feature) ?? []), ...(assembly?.parts ?? [])],
    [assembly?.parts, snapshot],
  );
  const checked = useMemo(
    () =>
      point || corners.length < 3
        ? undefined
        : toFootprint(
            corners.map(
              ({ crs: [x, y] }): Vec2 =>
                partMode ? snapBuildingPartCorner([x, y], neighbours) : [x, y],
            ),
          ),
    [point, corners, partMode, neighbours],
  );
  const footprint = checked?.ok ? checked.footprint : undefined;

  const drawn = useMemo(
    () =>
      stage === "shaping" ? build(maker, objectid, corners, footprint, shape, partMode) : undefined,
    [stage, maker, objectid, corners, footprint, shape, partMode],
  );
  const assemble = useCallback(
    (parts: readonly NewFeature[]) => {
      if (assembly === undefined) return undefined;
      if (assembly.target === undefined)
        return assembleBuilding(assembly.root, [], parts, assembly.virtual);
      return snapshot === undefined ? undefined : extendBuilding(snapshot, parts, assembly.virtual);
    },
    [assembly, snapshot],
  );
  const assembled = useMemo(
    () =>
      assembly === undefined || !drawn?.ok
        ? undefined
        : assemble([...assembly.parts, drawn.feature]),
    [assembly, assemble, drawn],
  );
  const stagedPreview = useMemo(() => {
    if (assembly === undefined || assembly.parts.length === 0 || assembled?.ok) return undefined;
    const staged = assemble(assembly.parts);
    return staged?.ok ? staged.feature : assembly.parts[0];
  }, [assembly, assemble, assembled]);
  const built: Builder["built"] = assembled?.ok ? assembled : drawn;

  const finishWith = useCallback(
    (list: readonly Corner[]) => {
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
      void readGround(result.footprint.points);
    },
    [readGround],
  );

  const newObjectid = () => setObjectid(`epsq-${crypto.randomUUID()}`);
  const drawPart = () => {
    resetDrawing();
    setReplacing(false);
    setCorners([]);
    setProblems([]);
    newObjectid();
    setShapeState((s) => ({ ...s, lod: 2 }));
    setStage("drawing");
  };

  return {
    stage,
    objectid,
    maker,
    replacing,
    corners,
    problems,
    shape,
    ground,
    footprint,
    built,
    placed,
    rectangle,
    assembly,
    assemblySource,
    assembled,
    stagedPreview,
    startExtension(selected) {
      const building = MAKERS.find((m) => m.kind === "building");
      if (building === undefined) return;
      const previous = collectBuildingParts(editing.open?.changeSet.operations ?? []).get(
        selected.objectid,
      );
      setMaker(building);
      setShapeState(startShape(building));
      rectangleRef.current = false;
      setRectangleState(false);
      setAssembly({
        root: selected.objectid,
        target: selected,
        parts: previous?.parts ?? [],
        virtual: previous?.virtual ?? false,
      });
      drawPart();
    },
    stagePart() {
      if (drawn?.ok !== true || shape.lod !== 2 || editing.busy) return;
      if (assembly === undefined) {
        setAssembly({
          root: objectid,
          parts: [
            { ...drawn.feature, objectid: `${objectid}-first`, className: BUILDING_PART_CLASS },
          ],
          virtual: false,
        });
      } else {
        if (!assembled?.ok) return;
        setAssembly({ ...assembly, parts: [...assembly.parts, drawn.feature] });
      }
      drawPart();
    },
    setVirtual(virtual) {
      setAssembly((current) => (current === undefined ? current : { ...current, virtual }));
    },
    start(next) {
      setAssembly(undefined);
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
      const restored = readBuildingAssemblyInputs(generator);
      const read = restored?.read ?? readToolInputs(generator);
      const tool = read && makerOf(read.kind, className);
      if (read === undefined || tool === undefined) return false;
      const height = Number(read.shape.base);
      const crs = read.points.map(([x, y]): Vec3 => [x, y, height]);
      const signal = resetDrawing();
      const ecef = await track("Opening the draft geometry", () => transform(crs, "ecef", signal));
      if (signal.aborted || ecef === undefined) return false;
      setAssembly(
        restored === undefined
          ? undefined
          : {
              root: target,
              parts: restored.parts,
              virtual: restored.virtual,
            },
      );
      setMaker(tool);
      setObjectid(restored?.lastPartId ?? target);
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
        void readGround([[crs[0], crs[1]]]);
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
      setAssembly(undefined);
      groundRun.current++;
      setGround(undefined);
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
      if (!editing.canEdit || editing.busy) return false;
      // A ground height read from a terrain layer cites the layer's file (ADR-0021).
      const groundSource =
        ground !== undefined && num(shape.base) === Number(ground.lowest.toFixed(2))
          ? ground.layer.sourceId
          : undefined;
      const citeGround = async () => {
        if (groundSource !== undefined) await editing.addSource(groundSource);
      };
      if (assembly !== undefined) {
        if (assembled?.ok !== true || drawn?.ok !== true || footprint === undefined) return false;
        const parts = [...assembly.parts, drawn.feature];
        const generator = { ...ADD_BUILDING_PARTS, inputs: { virtual: assembly.virtual } };
        if (assembly.target === undefined) {
          const made = toolInputs("building", footprint.points, shape);
          if (
            !(await editing.createFeature(assembled.feature, {
              ...generator,
              inputs: {
                ...made.inputs,
                virtual: assembly.virtual,
                lastPartId: drawn.feature.objectid,
                precedingParts: assembly.parts,
              },
            }))
          )
            return false;
          onAdded(assembly.root);
        } else {
          if (
            snapshot === undefined ||
            !(await editing.addBuildingParts({
              feature: assembled.feature,
              baseVersion: snapshot.version,
              parts,
              virtual: assembly.virtual,
              generator,
            }))
          )
            return false;
          onExtended(snapshot.version);
        }
        await citeGround();
        setAssembly(undefined);
        setObjectid(assembly.root);
        setStage("idle");
        return true;
      }
      const points = point
        ? corners.slice(0, 1).map((c): Vec2 => [c.crs[0], c.crs[1]])
        : footprint?.points;
      if (built?.ok !== true || points === undefined) return false;
      if (!(await editing.createFeature(built.feature, toolInputs(maker.kind, points, shape)))) {
        return false;
      }
      await citeGround();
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
        const features: MeshBatch["features"][number][] = [];
        const register = (tree: NewFeature, parent?: number) => {
          const index = features.length;
          features.push({
            id: -(index + 1),
            objectid: tree.objectid,
            className: tree.className,
            ...(parent === undefined ? {} : { parent }),
          });
          return index;
        };
        const surfaces = trees.flatMap((tree) => {
          const root = register(tree);
          const parts = tree.children.filter((c) => c.feature.className === BUILDING_PART_CLASS);
          if (parts.length === 0) return drawnSurfaces(tree).map((s) => ({ ...s, feature: root }));
          return parts.flatMap(({ feature: part }) => {
            const feature = register(part, root);
            return drawnSurfaces(part).map((s) => ({ ...s, feature }));
          });
        });
        const points = surfaces.flatMap(({ polygon }) =>
          [polygon.exterior, ...(polygon.interiors ?? [])].flat(),
        );
        const ecef = points.length === 0 ? [] : await transform(points, "ecef", controller.signal);
        if (controller.signal.aborted) return;
        if (ecef === undefined || ecef.length !== points.length) {
          setFailed(trees);
          return;
        }
        let next = 0;
        const placed = surfaces.map((s) => ({
          ...s,
          polygon: {
            exterior: s.polygon.exterior.map(() => ecef[next++] as Vec3),
            interiors:
              s.polygon.interiors?.map((ring) => ring.map(() => ecef[next++] as Vec3)) ?? [],
          },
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
      let feature = batch?.features[featureIndex];
      while (feature !== undefined && !objectids.has(feature.objectid)) {
        objectids.add(feature.objectid);
        feature = feature.parent === undefined ? undefined : batch?.features[feature.parent];
      }
    }
    return objectids;
  }, [batch]);
  const visible = useMemo(() => {
    const shown = new Set<string>();
    if (batch === undefined || trees.length === 0) return { batch: undefined, shown };
    const wanted = new Set(
      trees.flatMap((tree) => [
        tree.objectid,
        ...tree.children.flatMap((c) =>
          c.feature.className === BUILDING_PART_CLASS ? [c.feature.objectid] : [],
        ),
      ]),
    );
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
function drawnSurfaces(tree: NewFeature): { className: string; polygon: Polygon }[] {
  // A wall's openings fill holes in it: both are drawn (ADR-0024).
  const fillings = tree.children.filter((c) => c.property === FILLING_PROPERTY);
  // Drawn at the highest level of detail it has, as stored features are (ADR-0024).
  const top = Math.max(...tree.geometries.map((g) => Number(g.lod)));
  const own = tree.geometries
    .filter((g) => Number(g.lod) === top)
    .flatMap((g) => g.geometry.polygons.map((p) => ({ className: tree.className, polygon: p })));
  const parts = tree.children
    .filter((c) => c.property !== FILLING_PROPERTY)
    .flatMap((c) => drawnSurfaces(c.feature));
  // A solid repeats its boundary surfaces: they are drawn instead.
  return [
    ...(parts.length > 0 ? parts : own),
    ...fillings.flatMap((c) => drawnSurfaces(c.feature)),
  ];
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
  const { stage, shape, footprint, assembly, assemblySource, assembled } = builder;
  const editing = useEditing();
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
        className={assembly === undefined ? builder.maker.className : BUILDING_PART_CLASS}
        replacing={builder.replacing}
        {...(assembly?.target === undefined ? {} : { verb: "Add" })}
        step={stage === "drawing" ? "Footprint" : "Height and roof"}
      />
      {assembly !== undefined && (
        <p className="muted">
          {assembly.parts.length > 0 && (
            <>
              {assembly.parts.length} {assembly.parts.length === 1 ? "part ready" : "parts ready"} ·{" "}
            </>
          )}
          <Term topic="building-parts">Building parts help</Term>
        </p>
      )}
      {assembly?.target !== undefined && assemblySource?.status === "error" && (
        <>
          <ToolProblems problems={[assemblySource.message]} />
          <button type="button" className="link-button" onClick={assemblySource.retry}>
            Retry loading the building
          </button>
        </>
      )}
      {assembly?.target !== undefined &&
        assemblySource?.status === "ok" &&
        !assemblySource.data.ok && <ToolProblems problems={[assemblySource.data.problem]} />}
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
          {assembly === undefined && (
            <fieldset className="value-fields">
              <legend>Level of detail</legend>
              {([2, 1] as const).map((lod) => (
                <label key={lod} className="checkbox">
                  <input
                    type="radio"
                    name="lod"
                    checked={shape.lod === lod}
                    onChange={() =>
                      builder.setShape({ lod, ...(lod === 1 ? { roof: "flat" } : {}) })
                    }
                  />
                  {lod === 2 ? "LoD 2 · walls and roof surfaces" : "LoD 1 · a block"}
                </label>
              ))}
            </fieldset>
          )}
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
          <GroundNote builder={builder} />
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
          {assembly !== undefined && (
            <label
              className="checkbox"
              title="Use when the volumes meet across an imaginary boundary. Only their common surface is closed virtually."
            >
              <input
                type="checkbox"
                checked={assembly.virtual}
                onChange={(event) => builder.setVirtual(event.target.checked)}
              />
              Contacts are virtual divisions
            </label>
          )}
          <ToolProblems
            problems={[
              ...(builder.built?.ok === false ? builder.built.problems : []),
              ...(footprint === undefined && assembly !== undefined
                ? ["The snapped footprint is invalid. Redraw it with more space between corners."]
                : []),
              ...(assembled?.ok === false ? [assembled.problem] : []),
            ]}
          />
          <ToolActions
            replacing={builder.replacing}
            ready={assembly === undefined ? builder.built?.ok === true : assembled?.ok === true}
            onCancel={builder.cancel}
          >
            {shape.lod === 2 && (assembly !== undefined || !builder.replacing) && (
              <button
                type="button"
                className="button"
                disabled={
                  editing.busy ||
                  (assembly === undefined ? builder.built?.ok !== true : assembled?.ok !== true)
                }
                onClick={builder.stagePart}
              >
                Draw another part
              </button>
            )}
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
