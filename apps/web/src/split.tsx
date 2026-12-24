/**
 * Split a selected part or building in two (ADR-0018): a cut is drawn across its
 * footprint, the person picks which piece keeps the object ID (the larger by default) and a
 * roof for each, and the pieces go into the change set as one `split-feature`.
 */
import { collectSplits, type NewFeature, SPLIT } from "@epsq/core";
import {
  type CutFootprint,
  cutFootprint,
  KEPT_BY_CONTINUING,
  type PartShape,
  type ReadOptions,
  splitPart,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import { useCallback, useMemo, useRef, useState } from "react";
import { usePendingActivity, useTrackActivity } from "./activity.tsx";
import { transform } from "./crs-transform.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { ROOFS } from "./NewFeaturePanel.tsx";
import type { RoofTarget } from "./roof-correction.tsx";
import { type ToolHistory, useToolSteps } from "./tool-history.ts";
import {
  changeOf,
  metresText,
  type RoofShape,
  roofInputs,
  roofOf,
  UNTURNED,
} from "./tool-inputs.ts";
import {
  JoinCorners,
  LowerLodNote,
  Metres,
  RoofDirection,
  ToolActions,
  ToolHeader,
  ToolProblems,
  useSurfaceReader,
} from "./tool-parts.tsx";

type Side = "left" | "right";

interface CutPoint {
  readonly ecef: Vec3;
  readonly crs: Vec3;
}

export interface Splitter {
  readonly target: RoofTarget | undefined;
  /** What the tool read of the target: its footprint and roof, or why it cannot. */
  readonly part:
    | { readonly status: "loading" }
    | { readonly status: "ok"; readonly part: PartShape }
    | { readonly status: "error"; readonly message: string; readonly joinable: boolean }
    | undefined;
  /** The cut's points as clicked: none, one, or both. */
  readonly cut: readonly CutPoint[];
  /** The 3D view puts down the cut's points while this is true. */
  readonly drawing: boolean;
  readonly pieces:
    | { readonly ok: true; readonly pieces: CutFootprint }
    | { readonly ok: false; readonly problems: string[] }
    | undefined;
  readonly continuing: Side;
  readonly roofs: Readonly<Record<Side, RoofShape>>;
  readonly built:
    | { readonly ok: true; readonly continuing: NewFeature; readonly created: NewFeature }
    | { readonly ok: false; readonly problems: string[] }
    | undefined;
  /** The two pieces to draw in place of the target, while the tool is open. */
  readonly previews: readonly NewFeature[];
  readonly history: ToolHistory;
  start(target: RoofTarget, options?: ReadOptions): void;
  addPoint(ecef: Vec3): void;
  /** Take back the cut's last point. */
  removePoint(): void;
  /** Take a point of the cut, 0 or 1, to an Earth-centred place. */
  movePoint(index: number, ecef: Vec3): void;
  redraw(): void;
  setContinuing(side: Side): void;
  setRoof(side: Side, patch: Partial<RoofShape>): void;
  cancel(): void;
  add(): Promise<void>;
}

const NO_PREVIEWS: readonly NewFeature[] = [];

export function useSplitter(): Splitter {
  const editing = useEditing();
  const readSurfaces = useSurfaceReader();
  const track = useTrackActivity();
  const [target, setTarget] = useState<RoofTarget>();
  const [part, setPart] = useState<Splitter["part"]>();
  const [cut, setCut] = useState<readonly CutPoint[]>([]);
  const cutRef = useRef(cut);
  cutRef.current = cut;
  const [continuing, setContinuing] = useState<Side>("left");
  const [roofs, setRoofs] = useState<Readonly<Record<Side, RoofShape>>>({
    left: { roof: "flat", eaves: "", ridge: "", ...UNTURNED },
    right: { roof: "flat", eaves: "", ridge: "", ...UNTURNED },
  });
  const [newObjectid, setNewObjectid] = useState("");
  const history = useToolSteps(
    () => ({ cut: cutRef.current, continuing, roofs }),
    (step) => {
      setCut(step.cut);
      setContinuing(step.continuing);
      setRoofs(step.roofs);
    },
  );
  const { clear, record } = history;
  usePendingActivity(
    "Loading the building for the split",
    target !== undefined && part?.status === "loading",
  );

  const start = useCallback(
    (next: RoofTarget, options: ReadOptions = {}) => {
      clear();
      setTarget(next);
      setCut([]);
      setNewObjectid(`epsq-${crypto.randomUUID()}`);
      setPart({ status: "loading" });
      void readSurfaces(next, options).then((read) => {
        if (!read.ok) {
          setPart({ status: "error", message: read.message, joinable: read.joinable });
          return;
        }
        const { eavesHeight, ridgeHeight } = read.part;
        setPart({ status: "ok", part: read.part });
        // Both pieces start with the roof the part has now, as far as the tools can tell.
        const now: RoofShape = {
          roof: ridgeHeight - eavesHeight < 0.1 ? "flat" : "gable",
          eaves: metresText(eavesHeight),
          ridge: metresText(ridgeHeight),
          ...UNTURNED,
        };
        setRoofs({ left: now, right: now });
      });
    },
    [readSurfaces, clear],
  );

  const pieces = useMemo((): Splitter["pieces"] => {
    const [a, b] = cut;
    if (part?.status !== "ok" || a === undefined || b === undefined) return undefined;
    const result = cutFootprint(part.part.footprint, [
      [a.crs[0], a.crs[1]],
      [b.crs[0], b.crs[1]],
    ]);
    return result.ok ? result : { ok: false, problems: result.problems.map((p) => p.message) };
  }, [part, cut]);

  const built = useMemo((): Splitter["built"] => {
    const [a, b] = cut;
    if (target === undefined || part?.status !== "ok" || a === undefined || b === undefined) {
      return undefined;
    }
    const roof = (side: Side) => ({
      eavesHeight: Number(roofs[side].eaves),
      roof: roofOf(roofs[side]),
    });
    const result = splitPart({
      ...target,
      part: part.part,
      cut: [
        [a.crs[0], a.crs[1]],
        [b.crs[0], b.crs[1]],
      ],
      continuing,
      roofs: { left: roof("left"), right: roof("right") },
      newObjectid,
      newId: () => `epsq-${crypto.randomUUID()}`,
    });
    return result.ok ? result : { ok: false, problems: result.problems.map((p) => p.message) };
  }, [target, part, cut, continuing, roofs, newObjectid]);

  const previews = useMemo(
    () => (built?.ok === true ? [built.continuing, built.created] : NO_PREVIEWS),
    [built],
  );

  const cancel = useCallback(() => {
    clear();
    setTarget(undefined);
    setPart(undefined);
    setCut([]);
  }, [clear]);

  const addPoint = useCallback(
    (ecef: Vec3) => {
      void track("Placing a cut point", () => transform([ecef], "database")).then((crs) => {
        const at = crs?.[0];
        const list = cutRef.current;
        if (at === undefined || list.length >= 2) return;
        record();
        const next = [...list, { ecef, crs: at }];
        setCut(next);
        const [a, b] = next;
        if (part?.status !== "ok" || a === undefined || b === undefined) return;
        // The larger piece continues unless the person says otherwise (ADR-0018).
        const result = cutFootprint(part.part.footprint, [
          [a.crs[0], a.crs[1]],
          [b.crs[0], b.crs[1]],
        ]);
        if (result.ok) {
          const { left, right } = result.pieces;
          setContinuing(left.area >= right.area ? "left" : "right");
        }
      });
    },
    [part, track, record],
  );
  const movePoint = useCallback(
    (index: number, ecef: Vec3) => {
      void track("Placing a cut point", () => transform([ecef], "database")).then((crs) => {
        const at = crs?.[0];
        if (at === undefined || cutRef.current[index] === undefined) return;
        record();
        setCut(cutRef.current.map((point, i) => (i === index ? { ecef, crs: at } : point)));
      });
    },
    [track, record],
  );

  return {
    target,
    part,
    cut,
    drawing: target !== undefined && part?.status === "ok" && cut.length < 2,
    pieces,
    continuing,
    roofs,
    built,
    previews,
    history,
    start,
    addPoint,
    removePoint() {
      if (cut.length === 0) return;
      record();
      setCut(cut.slice(0, -1));
    },
    movePoint,
    redraw() {
      record();
      setCut([]);
    },
    setContinuing(side) {
      record("continuing");
      setContinuing(side);
    },
    setRoof(side, patch) {
      record(`${side} ${changeOf(patch)}`);
      setRoofs((current) => ({ ...current, [side]: { ...current[side], ...patch } }));
    },
    cancel,
    async add() {
      const [a, b] = cut;
      if (built?.ok !== true || a === undefined || b === undefined) return;
      const inputs = (side: Side) => roofInputs(roofs[side]);
      const plan = (p: CutPoint): Vec2 => [p.crs[0], p.crs[1]];
      const done = await editing.splitFeature({
        feature: built.continuing,
        pieces: [built.created],
        notInherited: [...KEPT_BY_CONTINUING],
        generator: {
          ...SPLIT,
          inputs: {
            cut: [plan(a), plan(b)],
            continuing,
            roofs: { left: inputs("left"), right: inputs("right") },
            ...(part?.status === "ok" && part.part.joined > 0 ? { joinCloseCorners: true } : {}),
          },
        },
      });
      if (done) cancel();
    },
  };
}

/** The tool's panel in the inspector column. */
export function SplitPanel(props: { readonly splitter: Splitter }) {
  const { splitter } = props;
  const { target, part, pieces } = splitter;
  const { open } = useEditing();
  if (target === undefined) return null;
  const replacing =
    open !== undefined && collectSplits(open.changeSet.operations).has(target.objectid);
  // The larger piece first: it is the one that usually continues.
  const sides: Side[] =
    pieces?.ok === true && pieces.pieces.right.area > pieces.pieces.left.area
      ? ["right", "left"]
      : ["left", "right"];
  return (
    <section className="new-building" aria-labelledby="split-title">
      <ToolHeader
        id="split-title"
        className={target.className}
        replacing
        verb="Split"
        step="In two, along a cut"
      />
      <p className="support">
        One piece keeps the object ID. The other gets a new ID and copies the attributes apart from
        external references. <Term topic="split">Split details</Term>
      </p>
      {part?.status === "loading" && <p className="muted">Reading its surfaces…</p>}
      {part?.status === "error" && <ToolProblems problems={[part.message]} />}
      {part?.status === "error" && part.joinable && (
        <JoinCorners onJoin={() => splitter.start(target, { joinCloseCorners: true })} />
      )}
      {part?.status === "ok" && <LowerLodNote parts={[part.part]} />}
      {part?.status === "ok" && splitter.cut.length < 2 && (
        <p>
          Draw the cut in the 3D view: click outside the footprint on one side, then outside it on
          the other. Points snap to corners and facades.{" "}
          <span className="muted">
            {splitter.cut.length === 0 ? "No point yet." : "One point down."}
          </span>
        </p>
      )}
      {pieces?.ok === false && <ToolProblems problems={pieces.problems} />}
      {pieces?.ok === true && (
        <form
          className="fields"
          aria-label="Pieces"
          onSubmit={(event) => {
            event.preventDefault();
            void splitter.add();
          }}
        >
          {sides.map((side, i) => {
            const shape = splitter.roofs[side];
            const area = pieces.pieces[side].area;
            return (
              <fieldset key={side} className="value-fields">
                <legend>
                  {i === 0 ? "Larger piece" : "Smaller piece"} · {area.toFixed(1)} m²
                </legend>
                <label className="checkbox">
                  <input
                    type="radio"
                    name="split-continuing"
                    checked={splitter.continuing === side}
                    onChange={() => splitter.setContinuing(side)}
                  />
                  Keeps the object ID
                </label>
                {ROOFS.map((roof) => (
                  <label key={roof.type} className="checkbox" title={roof.hint}>
                    <input
                      type="radio"
                      name={`split-roof-${side}`}
                      checked={shape.roof === roof.type}
                      onChange={() => splitter.setRoof(side, { roof: roof.type })}
                    />
                    {roof.label} roof
                  </label>
                ))}
                <Metres
                  id={`split-eaves-${side}`}
                  label={shape.roof === "flat" ? "Height" : "Eaves height"}
                  hint="Above the ground."
                  value={shape.eaves}
                  onChange={(eaves) => splitter.setRoof(side, { eaves })}
                />
                {shape.roof !== "flat" && (
                  <Metres
                    id={`split-ridge-${side}`}
                    label="Ridge height"
                    hint="Above the ground; higher than the eaves."
                    value={shape.ridge}
                    onChange={(ridge) => splitter.setRoof(side, { ridge })}
                  />
                )}
                <RoofDirection
                  shape={shape}
                  name={`split-ridge-direction-${side}`}
                  onChange={(patch) => splitter.setRoof(side, patch)}
                />
              </fieldset>
            );
          })}
          <ToolProblems problems={splitter.built?.ok === false ? splitter.built.problems : []} />
          <ToolActions
            replacing={replacing}
            ready={splitter.built?.ok === true}
            onCancel={splitter.cancel}
          >
            <button type="button" className="link-button" onClick={splitter.redraw}>
              Draw the cut again
            </button>
          </ToolActions>
        </form>
      )}
      {pieces?.ok !== true && (
        <div className="editor-actions">
          {splitter.cut.length > 0 && (
            <button type="button" className="link-button" onClick={splitter.redraw}>
              Draw the cut again
            </button>
          )}
          <button type="button" className="link-button" onClick={splitter.cancel}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
