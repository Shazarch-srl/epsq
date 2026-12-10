/**
 * Split a selected part or building in two (R3 step 5, ADR-0018): a cut is drawn across its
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
import { classLabel } from "@epsq/schema";
import { useCallback, useMemo, useRef, useState } from "react";
import { usePendingActivity, useTrackActivity } from "./activity.tsx";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { ROOFS } from "./NewFeaturePanel.tsx";
import { transform } from "./new-feature.tsx";
import type { RoofTarget } from "./roof-correction.tsx";
import { type RoofType, roofOf } from "./tool-inputs.ts";
import {
  JoinCorners,
  LowerLodNote,
  Metres,
  RidgeChoice,
  ToolActions,
  ToolHeader,
  ToolProblems,
  useSurfaceReader,
} from "./tool-parts.tsx";

type Side = "left" | "right";

interface RoofShape {
  readonly roof: RoofType;
  readonly eaves: string;
  readonly ridge: string;
  readonly ridgeAcross: boolean;
}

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
  start(target: RoofTarget, options?: ReadOptions): void;
  addPoint(ecef: Vec3): void;
  redraw(): void;
  setContinuing(side: Side): void;
  setRoof(side: Side, patch: Partial<RoofShape>): void;
  cancel(): void;
  add(): Promise<void>;
}

const metres = (value: number) => (Math.round(value * 100) / 100).toString();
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
    left: { roof: "flat", eaves: "", ridge: "", ridgeAcross: false },
    right: { roof: "flat", eaves: "", ridge: "", ridgeAcross: false },
  });
  const [newObjectid, setNewObjectid] = useState("");
  usePendingActivity(
    "Loading the building for the split",
    target !== undefined && part?.status === "loading",
  );

  const start = useCallback(
    (next: RoofTarget, options: ReadOptions = {}) => {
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
          eaves: metres(eavesHeight),
          ridge: metres(ridgeHeight),
          ridgeAcross: false,
        };
        setRoofs({ left: now, right: now });
      });
    },
    [readSurfaces],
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
    setTarget(undefined);
    setPart(undefined);
    setCut([]);
  }, []);

  const addPoint = useCallback(
    (ecef: Vec3) => {
      void track("Placing a cut point", () => transform([ecef], "database")).then((crs) => {
        const at = crs?.[0];
        const list = cutRef.current;
        if (at === undefined || list.length >= 2) return;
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
    [part, track],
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
    start,
    addPoint,
    redraw: () => setCut([]),
    setContinuing,
    setRoof: (side, patch) =>
      setRoofs((current) => ({ ...current, [side]: { ...current[side], ...patch } })),
    cancel,
    async add() {
      const [a, b] = cut;
      if (built?.ok !== true || a === undefined || b === undefined) return;
      const inputs = (side: Side) => {
        const shape = roofs[side];
        return {
          roof: shape.roof,
          eaves: Number(shape.eaves),
          ...(shape.roof === "flat" ? {} : { ridge: Number(shape.ridge) }),
          ...((shape.roof === "gable" || shape.roof === "shed") && shape.ridgeAcross
            ? { ridgeAcross: true }
            : {}),
        };
      };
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
  const what = classLabel(target.className).toLowerCase();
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
      <p className="muted">
        The piece that keeps the object ID continues the {what}: its ground and the walls and{" "}
        <Term topic="closure">closures</Term> on its stretch of footprint keep theirs. The other
        piece is a new {what} with the same attributes, except references to other systems. Where
        they meet, each gets a closure; both get new roofs.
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
                {(shape.roof === "gable" || shape.roof === "shed") && (
                  <RidgeChoice
                    roof={shape.roof}
                    name={`split-ridge-direction-${side}`}
                    across={shape.ridgeAcross}
                    onChange={(ridgeAcross) => splitter.setRoof(side, { ridgeAcross })}
                  />
                )}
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
