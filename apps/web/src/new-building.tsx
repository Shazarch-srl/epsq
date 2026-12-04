/**
 * The "New building" and "New land use area" flows (roadmap M2 and M4, guidelines rule 1
 * "class first"): choose what to make, draw its outline in the 3D view, give heights (and a
 * roof) with a live preview, then add it to the open change set as one `create-feature`
 * operation (ADR-0012). The tools in `@gromatica/geometry` name the classes; this file never
 * does.
 */

import { collectCreations, type NewFeature } from "@gromatica/core";
import {
  AREA_CLASSES,
  areaProperty,
  BUILDING_CLASS,
  type BuildingProblem,
  buildArea,
  buildBuilding,
  buildMeshBatch,
  type Footprint,
  type FootprintProblem,
  isRectangle,
  type MeshBatch,
  squareUp,
  toFootprint,
  type Vec3,
} from "@gromatica/geometry";
import { label } from "@gromatica/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { send, useResource } from "./api.ts";
import { useEditing } from "./editing.tsx";
import { CityGmlName } from "./help.tsx";

/** A footprint corner where it was put down (Earth-centred) and in the database CRS. */
interface Corner {
  readonly ecef: Vec3;
  readonly crs: Vec3;
}

export type RoofType = "flat" | "shed" | "gable" | "hip";

/** What is being made: a building, or a flat area such as land use. */
export type Kind = "building" | "area";

interface Shape {
  readonly lod: 1 | 2;
  /** The level of detail of an area, among those its class has. */
  readonly areaLod: 1 | 2 | 3;
  readonly roof: RoofType;
  /** Text as typed, in metres: ground height, eaves and ridge above the ground. */
  readonly base: string;
  readonly eaves: string;
  readonly ridge: string;
}

type Stage = "idle" | "drawing" | "shaping";

export interface NewBuilding {
  readonly stage: Stage;
  readonly kind: Kind;
  readonly corners: readonly Corner[];
  /** Why the footprint cannot be finished, or why a corner was not added. */
  readonly problems: readonly string[];
  readonly shape: Shape;
  readonly footprint: Footprint | undefined;
  readonly built:
    | { readonly ok: true; readonly feature: NewFeature }
    | { readonly ok: false; readonly problems: readonly BuildingProblem[] }
    | undefined;
  start(kind?: Kind): void;
  addCorner(ecef: Vec3): void;
  undo(): void;
  finish(): void;
  cancel(): void;
  redraw(): void;
  /** Make a roughly rectangular footprint exactly rectangular, so every roof fits it. */
  squareCorners(): void;
  setShape(patch: Partial<Shape>): void;
  add(): Promise<boolean>;
}

const TOOL: Readonly<Record<Kind, { tool: string; version: string }>> = {
  building: { tool: "gromatica-web building tool", version: "1" },
  area: { tool: "gromatica-web area tool", version: "1" },
};
const DEFAULT_SHAPE: Shape = {
  lod: 2,
  areaLod: 1,
  roof: "gable",
  base: "",
  eaves: "6",
  ridge: "9",
};
/** The class the area tool makes; the tool offers land use only so far. */
export const AREA_CLASS = AREA_CLASSES[0];
/** A second click this close to the last corner (m) is a double click, not a corner. */
const SAME_CORNER = 0.01;

/** Points between the database CRS and Earth-centred coordinates, by the server (PostGIS). */
async function transform(points: readonly Vec3[], to: "ecef" | "database") {
  const sent = await send<{ points: Vec3[] }>("POST", "/transform", { to, points });
  return sent.ok ? sent.data.points : undefined;
}

/** State and actions of the flow, shared by the 3D view and the inspector column. */
export function useNewBuilding(): NewBuilding {
  const editing = useEditing();
  const [stage, setStage] = useState<Stage>("idle");
  const [kind, setKind] = useState<Kind>("building");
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
  // Corner work runs in order, so a fast click or key cannot overtake a corner being placed.
  const queue = useRef<Promise<void>>(Promise.resolve());

  const checked = useMemo(
    () =>
      corners.length < 3
        ? undefined
        : toFootprint(corners.map((c): [number, number] => [c.crs[0], c.crs[1]])),
    [corners],
  );
  const footprint = checked?.ok ? checked.footprint : undefined;

  const built = useMemo(() => {
    if (stage !== "shaping" || footprint === undefined) return undefined;
    const [base, eaves, ridge] = [shape.base, shape.eaves, shape.ridge].map(Number);
    if (kind === "area") {
      const made = buildArea({
        objectid,
        className: AREA_CLASS,
        outline: footprint,
        height: shape.base.trim() === "" ? Number.NaN : (base ?? Number.NaN),
        lod: shape.areaLod,
      });
      return made.ok
        ? made
        : { ok: false as const, problems: [{ code: "height" as const, message: made.problem }] };
    }
    const roof =
      shape.roof === "flat"
        ? ({ type: "flat" } as const)
        : ({ type: shape.roof, ridgeHeight: ridge ?? Number.NaN } as const);
    if (!Number.isFinite(base)) {
      return {
        ok: false as const,
        problems: [{ code: "height" as const, message: "Enter the ground height in metres." }],
      };
    }
    return buildBuilding({
      objectid,
      footprint,
      baseHeight: base ?? 0,
      eavesHeight: eaves ?? Number.NaN,
      lod: shape.lod,
      roof,
    });
  }, [stage, kind, footprint, shape, objectid]);

  const finishWith = useCallback((list: readonly Corner[]) => {
    const result = toFootprint(list.map((c): [number, number] => [c.crs[0], c.crs[1]]));
    if (!result.ok) {
      setProblems(result.problems.map(footprintMessage));
      return;
    }
    const lowest = Math.min(...list.map((c) => c.crs[2]));
    const rectangle = isRectangle(result.footprint.points);
    setShapeState((s) => ({
      ...s,
      base: lowest.toFixed(2),
      roof: rectangle || s.roof === "flat" || s.roof === "shed" ? s.roof : "flat",
    }));
    setProblems([]);
    setStage("shaping");
  }, []);

  return {
    stage,
    kind,
    corners,
    problems,
    shape,
    footprint,
    built,
    start(next = "building") {
      setKind(next);
      setObjectid(`gromatica-${crypto.randomUUID()}`);
      setCorners([]);
      setProblems([]);
      setShapeState(DEFAULT_SHAPE);
      setStage("drawing");
    },
    addCorner(ecef) {
      queue.current = queue.current.then(async () => {
        const list = cornersRef.current;
        const first = list[0];
        if (list.length >= 3 && first !== undefined && distance(first.ecef, ecef) < 1e-6) {
          finishWith(list);
          return;
        }
        const last = list.at(-1);
        if (last !== undefined && distance(last.ecef, ecef) < SAME_CORNER) return;
        const [crs] = (await transform([ecef], "database")) ?? [];
        if (crs === undefined) {
          setProblems([
            "Could not place the corner: the Gromatica server did not answer. Try again.",
          ]);
          return;
        }
        setProblems([]);
        setCorners([...cornersRef.current, { ecef, crs }]);
      });
    },
    undo() {
      queue.current = queue.current.then(() => {
        setCorners(cornersRef.current.slice(0, -1));
        setProblems([]);
      });
    },
    finish() {
      // After the corners still being placed, so Enter right after a click counts that click.
      queue.current = queue.current.then(() => {
        if (cornersRef.current.length < 3) {
          setProblems(["Put down at least 3 corners first."]);
          return;
        }
        finishWith(cornersRef.current);
      });
    },
    cancel() {
      setStage("idle");
      setCorners([]);
      setProblems([]);
    },
    redraw() {
      setStage("drawing");
      setCorners([]);
      setProblems([]);
    },
    squareCorners() {
      const list = cornersRef.current;
      const squared = squareUp(list.map((c): [number, number] => [c.crs[0], c.crs[1]]));
      if (squared === undefined) return;
      // Earth-centred corners only close a drawing in progress; this comes after, so they stay.
      setCorners(
        list.map((c, i) => {
          const [x, y] = squared[i] ?? [c.crs[0], c.crs[1]];
          return { ecef: c.ecef, crs: [x, y, c.crs[2]] };
        }),
      );
    },
    setShape(patch) {
      setShapeState((s) => ({ ...s, ...patch }));
    },
    async add() {
      if (built?.ok !== true || footprint === undefined) return false;
      const added = await editing.createFeature(built.feature, {
        ...TOOL[kind],
        inputs:
          kind === "area"
            ? { outline: footprint.points, height: Number(shape.base), lod: shape.areaLod }
            : {
                footprint: footprint.points,
                baseHeight: Number(shape.base),
                eavesHeight: Number(shape.eaves),
                ...(shape.roof === "flat" ? {} : { ridgeHeight: Number(shape.ridge) }),
                roof: shape.roof,
                lod: shape.lod,
              },
      });
      if (added) {
        setStage("idle");
        setCorners([]);
      }
      return added;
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
 * Meshes of features that are not in the database yet: those created in the open change set
 * and the one being shaped. Their corners go to Earth-centred coordinates on the server,
 * a moment after the last change.
 */
export function useDrafts(preview: NewFeature | undefined): MeshBatch | undefined {
  const { open } = useEditing();
  const live = open?.changeSet.status === "draft" || open?.changeSet.status === "validated";
  const trees = useMemo(() => {
    const created = live ? [...collectCreations(open.changeSet.operations).values()] : [];
    return preview === undefined ? created : [...created, preview];
  }, [live, open, preview]);
  const [batch, setBatch] = useState<MeshBatch>();

  useEffect(() => {
    if (trees.length === 0) {
      setBatch(undefined);
      return;
    }
    let current = true;
    const timer = setTimeout(async () => {
      const surfaces = trees.flatMap((tree, feature) =>
        drawnSurfaces(tree).map((s) => ({ ...s, feature })),
      );
      const rings = surfaces.map((s) => s.polygon.exterior);
      const ecef = await transform(rings.flat(), "ecef");
      if (!current || ecef === undefined) return;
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
    }, 120);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [trees]);

  return batch;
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

const ROOFS: readonly { readonly type: RoofType; readonly label: string; readonly hint: string }[] =
  [
    { type: "flat", label: "Flat", hint: "One level roof at the given height." },
    { type: "shed", label: "Shed", hint: "One slope, low along the longest wall." },
    { type: "gable", label: "Gable", hint: "Two slopes meeting at a ridge along the long side." },
    { type: "hip", label: "Hip", hint: "Four slopes; a pyramid over a square." },
  ];

/** The flow's panel in the inspector column while a building or area is drawn or shaped. */
export function NewBuildingPanel(props: { readonly builder: NewBuilding }) {
  const { builder } = props;
  const editing = useEditing();
  const { stage, shape, footprint } = builder;
  if (stage === "idle") return null;
  if (builder.kind === "area") return <NewAreaPanel builder={builder} />;
  const rectangle = footprint !== undefined && isRectangle(footprint.points);
  const squarable =
    !rectangle &&
    squareUp(builder.corners.map((c): [number, number] => [c.crs[0], c.crs[1]])) !== undefined;
  const roofProblem = (type: RoofType) =>
    type === "flat"
      ? undefined
      : shape.lod === 1
        ? "LoD 1 buildings are blocks with flat roofs."
        : type !== "shed" && !rectangle
          ? `A ${type} roof needs a rectangular footprint.`
          : undefined;
  const problems = builder.built?.ok === false ? builder.built.problems.map((p) => p.message) : [];

  return (
    <section className="new-building" aria-labelledby="new-building-title">
      <header>
        <h3 id="new-building-title" className="feature-title">
          New {label(BUILDING_CLASS).toLowerCase()}
        </h3>
        <p className="muted">
          {stage === "drawing" ? "Step 1 of 2 · Footprint" : "Step 2 of 2 · Height and roof"}{" "}
          <CityGmlName name={BUILDING_CLASS} />
        </p>
      </header>

      {stage === "drawing" ? (
        <>
          <ol className="steps">
            <li>Click the corners of the footprint on the ground, in order.</li>
            <li>Corners snap to nearby building corners.</li>
            <li>
              Click the first corner or press <kbd>Enter</kbd> to finish.
            </li>
          </ol>
          <p className="muted" aria-live="polite">
            {builder.corners.length === 0
              ? "No corners yet."
              : `${builder.corners.length} corner${builder.corners.length === 1 ? "" : "s"}`}
            {" · "}
            <kbd>Backspace</kbd> removes the last · <kbd>Esc</kbd> cancels
          </p>
        </>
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
              to allow gable and hip roofs.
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
          {problems.length > 0 && (
            <ul className="bar-problem" role="alert">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className="editor-actions">
            <button
              type="submit"
              className="button primary"
              disabled={builder.built?.ok !== true || editing.busy}
            >
              Add to change set
            </button>
            <button type="button" className="button" onClick={builder.redraw}>
              Redraw footprint
            </button>
            <button type="button" className="link-button" onClick={builder.cancel}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {stage === "drawing" && (
        <div className="editor-actions">
          <button
            type="button"
            className="button primary"
            disabled={builder.corners.length < 3}
            onClick={builder.finish}
          >
            Finish footprint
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
      )}
      {builder.problems.length > 0 && (
        <ul className="bar-problem" role="alert">
          {builder.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The area flow: the outline, then the level of detail and height of the flat area. */
function NewAreaPanel(props: { readonly builder: NewBuilding }) {
  const { builder } = props;
  const editing = useEditing();
  const { stage, shape, footprint } = builder;
  const properties = useResource<{ readonly name: string }[]>(
    `/registry/classes/${encodeURIComponent(AREA_CLASS)}/properties`,
  );
  // The LoDs the class can hold a multi-surface in, as the registry says.
  const lods = ([1, 2, 3] as const).filter(
    (lod) =>
      properties?.status === "ok" && properties.data.some((p) => p.name === areaProperty(lod)),
  );
  const problems = builder.built?.ok === false ? builder.built.problems.map((p) => p.message) : [];
  const name = label(AREA_CLASS).toLowerCase();

  return (
    <section className="new-building" aria-labelledby="new-area-title">
      <header>
        <h3 id="new-area-title" className="feature-title">
          New {name} area
        </h3>
        <p className="muted">
          {stage === "drawing"
            ? "Step 1 of 2 · Outline"
            : "Step 2 of 2 · Level of detail and height"}{" "}
          <CityGmlName name={AREA_CLASS} />
        </p>
      </header>

      {stage === "drawing" ? (
        <>
          <ol className="steps">
            <li>Click the corners of the area on the ground, in order.</li>
            <li>
              Click the first corner or press <kbd>Enter</kbd> to finish.
            </li>
          </ol>
          <p className="muted" aria-live="polite">
            {builder.corners.length === 0
              ? "No corners yet."
              : `${builder.corners.length} corner${builder.corners.length === 1 ? "" : "s"}`}
            {" · "}
            <kbd>Backspace</kbd> removes the last · <kbd>Esc</kbd> cancels
          </p>
          <div className="editor-actions">
            <button
              type="button"
              className="button primary"
              disabled={builder.corners.length < 3}
              onClick={builder.finish}
            >
              Finish outline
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
      ) : (
        <form
          className="fields"
          aria-label="Level of detail and height"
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
          <fieldset className="value-fields">
            <legend>Level of detail</legend>
            {lods.length === 0 && <p className="muted">Reading the class from the registry…</p>}
            {lods.map((lod) => (
              <label key={lod} className="checkbox">
                <input
                  type="radio"
                  name="area-lod"
                  checked={shape.areaLod === lod}
                  onChange={() => builder.setShape({ areaLod: lod })}
                />
                LoD {lod} <CityGmlName name={areaProperty(lod)} />
              </label>
            ))}
          </fieldset>
          <Metres
            label="Height"
            hint="Of the flat area; the lowest corner by default."
            value={shape.base}
            onChange={(base) => builder.setShape({ base })}
          />
          {problems.length > 0 && (
            <ul className="bar-problem" role="alert">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className="editor-actions">
            <button
              type="submit"
              className="button primary"
              disabled={builder.built?.ok !== true || editing.busy || !lods.includes(shape.areaLod)}
            >
              Add to change set
            </button>
            <button type="button" className="button" onClick={builder.redraw}>
              Redraw outline
            </button>
            <button type="button" className="link-button" onClick={builder.cancel}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {builder.problems.length > 0 && (
        <ul className="bar-problem" role="alert">
          {builder.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Metres(props: {
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const id = `metres-${props.label.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <div className="field">
      <label htmlFor={id}>
        {props.label} <span className="muted">· {props.hint}</span>
      </label>
      <span className="metres">
        <input
          id={id}
          className="input"
          type="number"
          step="0.01"
          inputMode="decimal"
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
        />
        <span aria-hidden="true">m</span>
      </span>
    </div>
  );
}

/** Buildings added in the open change set, each removable until commit (guidelines rule 2). */
export function CreatedInChangeSet(props: { readonly onShow: (feature: NewFeature) => void }) {
  const editing = useEditing();
  const open = editing.open;
  if (open === undefined || !editing.canEdit) return null;
  const created = [...collectCreations(open.changeSet.operations).values()];
  if (created.length === 0) return null;
  return (
    <section className="inspector-section created" aria-labelledby="created-title">
      <h3 id="created-title" className="section-title">
        New in this change set <span className="muted">not in the model until committed</span>
      </h3>
      <ul className="created-list">
        {created.map((feature, i) => (
          <li key={feature.objectid}>
            <span>
              <button
                type="button"
                className="link-button"
                onClick={() => props.onShow(feature)}
                aria-label={`Show ${label(feature.className).toLowerCase()} ${i + 1} in 3D`}
              >
                {label(feature.className)} {i + 1}
              </button>
              <CityGmlName name={feature.className} />
            </span>
            <button
              type="button"
              className="link-button"
              disabled={editing.busy}
              onClick={() => void editing.revertCreation(feature.objectid)}
              aria-label={`Remove ${label(feature.className).toLowerCase()} ${i + 1} from the change set`}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
