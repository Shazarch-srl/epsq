/**
 * The flows that make new features (roadmap M2 and M4, guidelines rule 1 "class first"):
 * choose what to make from the tool catalogue (`makers.ts`), draw its outline or click where it
 * stands in the 3D view, give its sizes with a live preview, then add it to the open change set
 * as one `create-feature` operation (ADR-0012). Tools that place at a point keep placing until
 * Esc. The tools in `@epsq/geometry` name the classes; this file never does.
 */

import { ADD_BUILDING_PARTS, collectBuildingParts, type NewFeature } from "@epsq/core";
import {
  assembleBuilding,
  type BuildingPartsSource,
  buildingPartSideHeight,
  buildingPartSides,
  distance,
  extendBuilding,
  type Footprint,
  type FootprintProblem,
  isRectangle,
  snapBuildingPartCorner,
  squareUp,
  toFootprint,
  treeAttributes,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTrackActivity } from "./activity.tsx";
import { type Resource, send, useResource } from "./api.ts";
import type { GroundReading } from "./api-types.ts";
import { type Built, buildFeature, type Corner, num } from "./build-feature.ts";
import { asFirstPart, type DraftBuilding } from "./draft-building.ts";
import { useEditing } from "./editing.tsx";
import { MAKERS, type Maker, makerOf, presetsOf } from "./makers.ts";
import { type ContactSide, type PartContactPoint, sharedPartSide } from "./part-contact.ts";
import {
  DEFAULT_SHAPE,
  type Generator,
  isPointKind,
  readBuildingAssemblyInputs,
  readToolInputs,
  type Shape,
  toolInputs,
  treeOf,
} from "./tool-inputs.ts";

type Stage = "idle" | "checking" | "drawing" | "shaping";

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
  readonly groundApplied: boolean;
  useGround(): void;
  readonly contactSides: readonly ContactSide[];
  readonly sharedSide: ContactSide | undefined;
  readonly footprint: Footprint | undefined;
  readonly built: Built;
  /** Features this run of a point tool has added so far. */
  readonly placed: number;
  /** Two corners give a side, and the next click or a typed depth the rectangle on it. */
  readonly rectangle: boolean;
  start(maker: Maker): void;
  /**
   * Check a current building can take a part, its footprint drawn at once when it can; a
   * building of the change set takes one at once.
   */
  startExtension(target: AssemblyTarget | DraftBuilding): void;
  readonly assembly: Assembly | undefined;
  readonly assemblySource: Resource<BuildingPartsSource> | undefined;
  readonly assembled: ReturnType<typeof assembleBuilding> | undefined;
  readonly stagedPreview: NewFeature | undefined;
  stagePart(): void;
  setVirtual(virtual: boolean): void;
  /** Open the tool that made a feature of the change set on its inputs; false if it cannot. */
  reshape(objectid: string, className: string, generator: Generator | undefined): Promise<boolean>;
  addCorner(ecef: Vec3, contact?: PartContactPoint): void;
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

/** The fields a tool starts with: its first preset, for tools that have presets. */
const startShape = (maker: Maker): Shape => ({ ...DEFAULT_SHAPE, ...presetsOf(maker)[0]?.fields });

/**
 * State and actions of the flow, shared by the 3D view and the inspector column. `onAdded`
 * hears of each feature added to the change set, by objectid.
 */
export function useBuilder(
  onAdded: (objectid: string) => void,
  onExtended: (id: number) => void,
  selectedId: number | undefined,
): Builder {
  const editing = useEditing();
  const track = useTrackActivity();
  const [stage, setStage] = useState<Stage>("idle");
  const [assembly, setAssembly] = useState<Assembly>();
  const target = assembly?.target;
  const changedSelection = stage === "checking" && target?.id !== selectedId;
  const assemblySource = useResource<BuildingPartsSource>(
    target === undefined || changedSelection ? null : `/features/${target.id}/building-parts`,
    "Checking whether the building can take a part",
  );
  const snapshot =
    assemblySource?.status === "ok" &&
    assemblySource.data.ok &&
    assemblySource.data.snapshot.version === target?.id
      ? assemblySource.data.snapshot
      : undefined;
  // Another selection, or a change set that can no longer change, ends the check: the part
  // would have nowhere to go.
  const stale = stage === "checking" && (changedSelection || !editing.canEdit);
  useEffect(() => {
    if (!stale) return;
    setAssembly(undefined);
    setStage("idle");
  }, [stale]);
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
  const [groundApplied, setGroundApplied] = useState(false);
  const groundRun = useRef(0);
  const editedBase = useRef(false);
  /** The terrain under what was drawn: suggests the ground, unless no layer covers it. */
  const readGround = useCallback(
    async (points: readonly Vec2[], source: "terrain" | "shared side" = "terrain") => {
      const run = ++groundRun.current;
      editedBase.current = false;
      setGround(undefined);
      setGroundApplied(false);
      const sent = await track("Reading the ground from the terrain", () =>
        send<GroundReading | null>("POST", "/terrains/ground", { points }),
      );
      if (run !== groundRun.current || !sent.ok || sent.data === null) return;
      const reading = sent.data;
      setGround(reading);
      if (!editedBase.current && source === "terrain") {
        setShapeState((s) => ({ ...s, base: reading.lowest.toFixed(2) }));
        setGroundApplied(true);
      }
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
    setGroundApplied(false);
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
  const contactSides = useMemo(() => {
    const names = new Map(snapshot?.members.map(({ feature, name }) => [feature.objectid, name]));
    assembly?.parts.forEach((part, i) => {
      names.set(part.objectid, `New part ${i + 1}`);
    });
    return buildingPartSides(neighbours).map((side) => ({
      ...side,
      label: names.get(side.part) ?? side.part,
    }));
  }, [neighbours, snapshot, assembly?.parts]);
  const sharedSide = sharedPartSide(corners);
  const checked = useMemo(
    () =>
      point || corners.length < 3
        ? undefined
        : toFootprint(
            corners.map(
              ({ crs: [x, y], side }): Vec2 =>
                partMode && side === undefined
                  ? snapBuildingPartCorner([x, y], neighbours)
                  : [x, y],
            ),
          ),
    [point, corners, partMode, neighbours],
  );
  const footprint = checked?.ok ? checked.footprint : undefined;

  const drawn = useMemo(
    () =>
      stage === "shaping"
        ? buildFeature(maker, objectid, corners, footprint, shape, partMode)
        : undefined,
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
  const built: Built = assembled?.ok ? assembled : drawn;

  const finishWith = useCallback(
    (list: readonly Corner[]) => {
      const result = toFootprint(list.map((c): Vec2 => [c.crs[0], c.crs[1]]));
      if (!result.ok) {
        setProblems(result.problems.map(footprintMessage));
        return;
      }
      const lowest = Math.min(...list.map((c) => c.crs[2]));
      const rectangle = isRectangle(result.footprint.points);
      const side = sharedPartSide(list);
      const height = side === undefined ? undefined : buildingPartSideHeight(side);
      // Keep the stored elevation, including precision finer than a centimetre at the contact.
      const base = side === undefined ? lowest.toFixed(2) : (height?.toString() ?? "");
      setShapeState((s) => ({
        ...s,
        base,
        roof: rectangle || s.roof !== "hip" ? s.roof : "flat",
      }));
      setProblems([]);
      drawingRun.current?.abort();
      setStage("shaping");
      void readGround(result.footprint.points, side === undefined ? "terrain" : "shared side");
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

  // Once the building is known to take a part, its footprint is drawn at once: what the part
  // does to the stored shape is said over the 3D view, not asked for in the inspector.
  const drawable = stage === "checking" && !stale && snapshot !== undefined;
  const drawExtension = useRef<() => void>(undefined);
  /** Draw a part of the building `next` gathers, from the building tool's first fields. */
  const drawAssemblyPart = (next: Assembly) => {
    const building = MAKERS.find((m) => m.kind === "building");
    if (building === undefined) return;
    setMaker(building);
    setShapeState(startShape(building));
    rectangleRef.current = false;
    setRectangleState(false);
    setAssembly(next);
    drawPart();
  };
  drawExtension.current = () => {
    if (target === undefined) return;
    const operations = editing.open?.changeSet.operations ?? [];
    const previous = collectBuildingParts(operations).get(target.objectid);
    const parts = previous?.parts ?? [];
    drawAssemblyPart({ root: target.objectid, target, parts, virtual: previous?.virtual ?? false });
  };
  useEffect(() => {
    if (drawable) drawExtension.current?.();
  }, [drawable]);

  return {
    stage,
    objectid,
    maker,
    replacing,
    corners,
    problems,
    shape,
    ground,
    groundApplied,
    useGround() {
      if (ground === undefined) return;
      editedBase.current = true;
      setGroundApplied(true);
      setShapeState((s) => ({ ...s, base: ground.lowest.toFixed(2) }));
    },
    contactSides,
    sharedSide,
    footprint,
    built,
    placed,
    rectangle,
    assembly,
    assemblySource,
    assembled,
    stagedPreview,
    startExtension(selected) {
      if ("root" in selected) return drawAssemblyPart(selected);
      setAssembly({ root: selected.objectid, target: selected, parts: [], virtual: false });
      setStage("checking");
    },
    stagePart() {
      if (drawn?.ok !== true || shape.lod !== 2 || editing.busy) return;
      if (assembly === undefined) {
        setAssembly({ root: objectid, parts: [asFirstPart(drawn.feature)], virtual: false });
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
    addCorner(ecef, contact) {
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
        const crs =
          contact?.crs ??
          (
            await track(point ? "Placing the feature" : "Placing a corner", () =>
              transform([ecef], "database", signal),
            )
          )?.[0];
        if (signal.aborted) return;
        if (crs === undefined) {
          setProblems(["Could not place the point: the EPSq server did not answer. Try again."]);
          return;
        }
        setProblems([]);
        if (!point) {
          const next = [
            ...cornersRef.current,
            contact === undefined ? { ecef, crs } : { ecef, crs, side: contact.side },
          ];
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
      setGroundApplied(false);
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
      if (sharedPartSide(list) !== undefined) return;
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
      if (patch.base !== undefined) {
        editedBase.current = true;
        setGroundApplied(false);
      }
      setShapeState((s) => ({ ...s, ...patch }));
    },
    async add() {
      if (!editing.canEdit || editing.busy) return false;
      // A ground height read from a terrain layer cites the layer's file (ADR-0021).
      const groundSource =
        groundApplied &&
        ground !== undefined &&
        num(shape.base) === Number(ground.lowest.toFixed(2))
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
