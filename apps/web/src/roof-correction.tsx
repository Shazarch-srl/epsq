/**
 * Correct the roof of a selected part or building (R3, ADR-0017): its footprint stays, a new
 * roof is chosen and previewed in the 3D view, and the new shape goes into the change set as
 * one `reshape-feature`. What stands on the footprint keeps its identity; the roof is new.
 */
import { collectReshapes, type NewFeature, ROOF_CORRECTION } from "@epsq/core";
import { correctRoof, type PartShape, type ReadOptions } from "@epsq/geometry";
import { useCallback, useMemo, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { ROOFS } from "./NewFeaturePanel.tsx";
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

/** The feature whose roof is corrected: its current row, objectid and class. */
export interface RoofTarget {
  readonly id: number;
  readonly objectid: string;
  readonly className: string;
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
  readonly history: ToolHistory;
  start(target: RoofTarget, options?: ReadOptions): void;
  setShape(patch: Partial<RoofShape>): void;
  cancel(): void;
  add(): Promise<void>;
}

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
    ...UNTURNED,
  });
  const history = useToolSteps(() => shape, setShapeState);
  const { clear } = history;

  const start = useCallback(
    (next: RoofTarget, options: ReadOptions = {}) => {
      clear();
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
          ...UNTURNED,
          roof: ridgeHeight - eavesHeight < 0.1 ? "flat" : "gable",
          eaves: metresText(eavesHeight),
          ridge: metresText(ridgeHeight),
        });
      });
    },
    [readSurfaces, clear],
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
    clear();
    setTarget(undefined);
    setPart(undefined);
  }, [clear]);

  return {
    target,
    part,
    shape,
    built,
    preview: built?.ok === true ? built.feature : undefined,
    history,
    start,
    setShape(patch) {
      history.record(changeOf(patch));
      setShapeState((current) => ({ ...current, ...patch }));
    },
    cancel,
    async add() {
      if (built?.ok !== true) return;
      const inputs = {
        ...roofInputs(shape),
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
  return (
    <section className="new-building" aria-labelledby="roof-correction-title">
      <ToolHeader
        id="roof-correction-title"
        className={target.className}
        replacing
        step="Correct the roof"
      />
      <p className="support">
        The footprint and object ID stay. The <Term topic="roof-correction">roof surfaces</Term> are
        replaced.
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
            roof now {metresText(part.part.eavesHeight)}–{metresText(part.part.ridgeHeight)} m above
            the ground
          </p>
          <LowerLodNote parts={[part.part]} />
          <fieldset className="value-fields">
            <legend>
              <Term topic="roof-shapes">Roof shapes</Term>
            </legend>
            {ROOFS.map((roof) => (
              <label key={roof.type} className="checkbox" title={roof.hint}>
                <input
                  type="radio"
                  name="corrected-roof"
                  aria-description={roof.hint}
                  checked={shape.roof === roof.type}
                  onChange={() => corrector.setShape({ roof: roof.type })}
                />
                {roof.label}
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
          <RoofDirection shape={shape} onChange={corrector.setShape} />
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
