/**
 * Correct the roof of a selected part or building (R3, ADR-0017): its footprint stays, a new
 * roof is chosen and previewed in the 3D view, and the new shape goes into the change set as
 * one `reshape-feature`. What stands on the footprint keeps its identity; the roof is new.
 */
import { collectReshapes, type NewFeature, ROOF_CORRECTION } from "@epsq/core";
import { correctRoof, type PartShape, type ReadOptions } from "@epsq/geometry";
import { classLabel } from "@epsq/schema";
import { useCallback, useMemo, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { ROOFS } from "./NewFeaturePanel.tsx";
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

/** The feature whose roof is corrected: its current row, objectid and class. */
export interface RoofTarget {
  readonly id: number;
  readonly objectid: string;
  readonly className: string;
}

interface RoofShape {
  readonly roof: RoofType;
  readonly eaves: string;
  readonly ridge: string;
  readonly ridgeAcross: boolean;
}

export interface RoofCorrector {
  readonly target: RoofTarget | undefined;
  /** What the tool read of the target: its footprint and current roof, or why it cannot. */
  readonly part:
    | { readonly status: "loading" }
    | { readonly status: "ok"; readonly part: PartShape }
    | { readonly status: "error"; readonly message: string; readonly joinable: boolean }
    | undefined;
  readonly shape: RoofShape;
  readonly built:
    | { readonly ok: true; readonly feature: NewFeature }
    | { readonly ok: false; readonly problems: string[] }
    | undefined;
  /** The new shape to draw in place of the target, while the tool is open. */
  readonly preview: NewFeature | undefined;
  start(target: RoofTarget, options?: ReadOptions): void;
  setShape(patch: Partial<RoofShape>): void;
  cancel(): void;
  add(): Promise<void>;
}

const metres = (value: number) => (Math.round(value * 100) / 100).toString();

export function useRoofCorrector(): RoofCorrector {
  const editing = useEditing();
  const readSurfaces = useSurfaceReader();
  const [target, setTarget] = useState<RoofTarget>();
  const [part, setPart] = useState<RoofCorrector["part"]>();
  usePendingActivity(
    "Loading the building for roof correction",
    target !== undefined && part?.status === "loading",
  );
  const [shape, setShapeState] = useState<RoofShape>({
    roof: "gable",
    eaves: "",
    ridge: "",
    ridgeAcross: false,
  });

  const start = useCallback(
    (next: RoofTarget, options: ReadOptions = {}) => {
      setTarget(next);
      setPart({ status: "loading" });
      void readSurfaces(next, options).then((read) => {
        if (!read.ok) {
          setPart({ status: "error", message: read.message, joinable: read.joinable });
          return;
        }
        const { eavesHeight, ridgeHeight } = read.part;
        setPart({ status: "ok", part: read.part });
        setShapeState({
          ridgeAcross: false,
          roof: ridgeHeight - eavesHeight < 0.1 ? "flat" : "gable",
          eaves: metres(eavesHeight),
          ridge: metres(ridgeHeight),
        });
      });
    },
    [readSurfaces],
  );

  const built = useMemo((): RoofCorrector["built"] => {
    if (target === undefined || part?.status !== "ok") return undefined;
    const result = correctRoof({
      ...target,
      part: part.part,
      eavesHeight: Number(shape.eaves),
      roof: roofOf(shape),
      newId: () => `epsq-${crypto.randomUUID()}`,
    });
    return result.ok ? result : { ok: false, problems: result.problems.map((p) => p.message) };
  }, [target, part, shape]);

  const cancel = useCallback(() => {
    setTarget(undefined);
    setPart(undefined);
  }, []);

  return {
    target,
    part,
    shape,
    built,
    preview: built?.ok === true ? built.feature : undefined,
    start,
    setShape: (patch) => setShapeState((current) => ({ ...current, ...patch })),
    cancel,
    async add() {
      if (built?.ok !== true) return;
      const inputs = {
        roof: shape.roof,
        eaves: Number(shape.eaves),
        ...(shape.roof === "flat" ? {} : { ridge: Number(shape.ridge) }),
        ...((shape.roof === "gable" || shape.roof === "shed") && shape.ridgeAcross
          ? { ridgeAcross: true }
          : {}),
        ...(part?.status === "ok" && part.part.joined > 0 ? { joinCloseCorners: true } : {}),
      };
      if (await editing.reshapeFeature(built.feature, { ...ROOF_CORRECTION, inputs })) cancel();
    },
  };
}

/** The tool's panel in the inspector column. */
export function RoofCorrectionPanel(props: { readonly corrector: RoofCorrector }) {
  const { corrector } = props;
  const { target, part, shape } = corrector;
  const { open } = useEditing();
  if (target === undefined) return null;
  const replacing =
    open !== undefined && collectReshapes(open.changeSet.operations).has(target.objectid);
  const what = classLabel(target.className).toLowerCase();
  return (
    <section className="new-building" aria-labelledby="roof-correction-title">
      <ToolHeader
        id="roof-correction-title"
        className={target.className}
        replacing
        step="Correct the roof"
      />
      <p className="muted">
        The footprint stays. The {what} keeps its object ID, and so do its ground, its walls and the{" "}
        <Term topic="closure">closures</Term> toward its neighbours; the roof gets new surfaces and
        ends the old ones, with the walls standing on it.
      </p>
      {part?.status === "loading" && <p className="muted">Reading its surfaces…</p>}
      {part?.status === "error" && <ToolProblems problems={[part.message]} />}
      {part?.status === "error" && part.joinable && (
        <JoinCorners onJoin={() => corrector.start(target, { joinCloseCorners: true })} />
      )}
      {part?.status === "ok" && (
        <form
          className="fields"
          aria-label="New roof"
          onSubmit={(event) => {
            event.preventDefault();
            void corrector.add();
          }}
        >
          <p className="muted">
            Footprint {part.part.footprint.area.toFixed(1)} m² · {part.part.footprint.points.length}{" "}
            corners
            {part.part.joined > 0 && ` (${part.part.joined} joined, each less than 1 cm away)`} ·
            roof now {metres(part.part.eavesHeight)}–{metres(part.part.ridgeHeight)} m above the
            ground
          </p>
          <LowerLodNote parts={[part.part]} />
          <fieldset className="value-fields">
            <legend>Roof</legend>
            {ROOFS.map((roof) => (
              <label key={roof.type} className="checkbox" title={roof.hint}>
                <input
                  type="radio"
                  name="corrected-roof"
                  checked={shape.roof === roof.type}
                  onChange={() => corrector.setShape({ roof: roof.type })}
                />
                {roof.label}
                <span className="muted"> · {roof.hint}</span>
              </label>
            ))}
          </fieldset>
          <Metres
            label={shape.roof === "flat" ? "Height" : "Eaves height"}
            hint="Above the ground."
            value={shape.eaves}
            onChange={(eaves) => corrector.setShape({ eaves })}
          />
          {shape.roof !== "flat" && (
            <Metres
              label="Ridge height"
              hint="Above the ground; higher than the eaves."
              value={shape.ridge}
              onChange={(ridge) => corrector.setShape({ ridge })}
            />
          )}
          {(shape.roof === "gable" || shape.roof === "shed") && (
            <RidgeChoice
              roof={shape.roof}
              across={shape.ridgeAcross}
              onChange={(ridgeAcross) => corrector.setShape({ ridgeAcross })}
            />
          )}
          <ToolProblems problems={corrector.built?.ok === false ? corrector.built.problems : []} />
          <ToolActions
            replacing={replacing}
            ready={corrector.built?.ok === true}
            onCancel={corrector.cancel}
          />
        </form>
      )}
      {part?.status !== "ok" && (
        <div className="editor-actions">
          <button type="button" className="link-button" onClick={corrector.cancel}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
