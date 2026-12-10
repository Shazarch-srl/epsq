/**
 * Merge selected parts, or buildings, whose footprints touch (R3 step 5, ADR-0018): the person
 * picks which one keeps the object ID (the largest by default) and the roof over the whole, and
 * the result goes into the change set as one `merge-features`; the others end in it.
 */
import { collectMerges, MERGE, type NewFeature } from "@epsq/core";
import { mergeParts, type PartShape, type ReadOptions } from "@epsq/geometry";
import { classLabel } from "@epsq/schema";
import { useCallback, useMemo, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { ROOFS } from "./NewFeaturePanel.tsx";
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

interface RoofShape {
  readonly roof: RoofType;
  readonly eaves: string;
  readonly ridge: string;
  readonly ridgeAcross: boolean;
}

export interface Merger {
  readonly targets: readonly RoofTarget[];
  /** What the tool read of each target, or why it cannot. */
  readonly parts:
    | { readonly status: "loading" }
    | { readonly status: "ok"; readonly parts: readonly PartShape[] }
    | { readonly status: "error"; readonly message: string; readonly joinable: boolean }
    | undefined;
  /** The objectid of the one that continues. */
  readonly continuing: string | undefined;
  readonly shape: RoofShape;
  readonly built:
    | { readonly ok: true; readonly feature: NewFeature }
    | { readonly ok: false; readonly problems: string[] }
    | undefined;
  /** The merged feature to draw in place of the targets, while the tool is open. */
  readonly previews: readonly NewFeature[];
  start(targets: readonly RoofTarget[], options?: ReadOptions): void;
  setContinuing(objectid: string): void;
  setShape(patch: Partial<RoofShape>): void;
  cancel(): void;
  add(): Promise<void>;
}

const metres = (value: number) => (Math.round(value * 100) / 100).toString();
const NO_PREVIEWS: readonly NewFeature[] = [];
const NO_TARGETS: readonly RoofTarget[] = [];

export function useMerger(): Merger {
  const editing = useEditing();
  const readSurfaces = useSurfaceReader();
  const [targets, setTargets] = useState<readonly RoofTarget[]>(NO_TARGETS);
  const [parts, setParts] = useState<Merger["parts"]>();
  usePendingActivity(
    "Loading the buildings for the merge",
    targets.length > 0 && parts?.status === "loading",
  );
  const [continuing, setContinuing] = useState<string>();
  const [shape, setShapeState] = useState<RoofShape>({
    roof: "flat",
    eaves: "",
    ridge: "",
    ridgeAcross: false,
  });

  const start = useCallback(
    (next: readonly RoofTarget[], options: ReadOptions = {}) => {
      setTargets(next);
      setParts({ status: "loading" });
      void Promise.all(next.map((target) => readSurfaces(target, options))).then((reads) => {
        const failed = reads.findIndex((r) => !r.ok);
        const read = reads.flatMap((r) => (r.ok ? [r.part] : []));
        if (failed >= 0 || read.length !== next.length) {
          const bad = reads[failed];
          setParts({
            status: "error",
            message: `${next[failed]?.objectid}: ${bad !== undefined && !bad.ok ? bad.message : ""}`,
            joinable: bad !== undefined && !bad.ok && bad.joinable,
          });
          return;
        }
        setParts({ status: "ok", parts: read });
        // The largest continues unless the person says otherwise (ADR-0018), with its roof.
        const largest = read.reduce(
          (best, p, i) => (p.footprint.area > (read[best]?.footprint.area ?? 0) ? i : best),
          0,
        );
        const part = read[largest];
        setContinuing(next[largest]?.objectid);
        if (part !== undefined) {
          setShapeState({
            roof: part.ridgeHeight - part.eavesHeight < 0.1 ? "flat" : "gable",
            eaves: metres(part.eavesHeight),
            ridge: metres(part.ridgeHeight),
            ridgeAcross: false,
          });
        }
      });
    },
    [readSurfaces],
  );

  const built = useMemo((): Merger["built"] => {
    if (parts?.status !== "ok" || continuing === undefined) return undefined;
    const index = targets.findIndex((t) => t.objectid === continuing);
    const target = targets[index];
    const part = parts.parts[index];
    if (target === undefined || part === undefined) return undefined;
    const result = mergeParts({
      objectid: target.objectid,
      className: target.className,
      part,
      merged: parts.parts.filter((_, i) => i !== index),
      eavesHeight: Number(shape.eaves),
      roof: roofOf(shape),
      newId: () => `epsq-${crypto.randomUUID()}`,
    });
    return result.ok ? result : { ok: false, problems: result.problems.map((p) => p.message) };
  }, [targets, parts, continuing, shape]);

  const previews = useMemo(() => (built?.ok === true ? [built.feature] : NO_PREVIEWS), [built]);

  const cancel = useCallback(() => {
    setTargets(NO_TARGETS);
    setParts(undefined);
    setContinuing(undefined);
  }, []);

  return {
    targets,
    parts,
    continuing,
    shape,
    built,
    previews,
    start,
    setContinuing,
    setShape: (patch) => setShapeState((current) => ({ ...current, ...patch })),
    cancel,
    async add() {
      if (built?.ok !== true || continuing === undefined) return;
      const inputs = {
        continuing,
        roof: shape.roof,
        eaves: Number(shape.eaves),
        ...(shape.roof === "flat" ? {} : { ridge: Number(shape.ridge) }),
        ...((shape.roof === "gable" || shape.roof === "shed") && shape.ridgeAcross
          ? { ridgeAcross: true }
          : {}),
        ...(parts?.status === "ok" && parts.parts.some((p) => p.joined > 0)
          ? { joinCloseCorners: true }
          : {}),
      };
      const done = await editing.mergeFeatures({
        feature: built.feature,
        merged: targets.map((t) => t.objectid).filter((id) => id !== continuing),
        generator: { ...MERGE, inputs },
      });
      if (done) cancel();
    },
  };
}

/** The tool's panel in the inspector column. */
export function MergePanel(props: { readonly merger: Merger }) {
  const { merger } = props;
  const { targets, parts, shape } = merger;
  const { open } = useEditing();
  const [first] = targets;
  if (first === undefined) return null;
  const replacing =
    open !== undefined &&
    merger.continuing !== undefined &&
    collectMerges(open.changeSet.operations).has(merger.continuing);
  const what = classLabel(first.className).toLowerCase();
  return (
    <section className="new-building" aria-labelledby="merge-title">
      <ToolHeader
        id="merge-title"
        className={first.className}
        replacing
        verb="Merge into one"
        step="The others end in it"
      />
      <p className="muted">
        The one that keeps the object ID continues, over all the footprints: its ground and the
        walls and <Term topic="closure">closures</Term> on its own footprint keep theirs; the walls
        of the others are new. The others end, with their attributes; the closures where they met
        go, and the roof is new.
      </p>
      {parts?.status === "loading" && <p className="muted">Reading their surfaces…</p>}
      {parts?.status === "error" && <ToolProblems problems={[parts.message]} />}
      {parts?.status === "error" && parts.joinable && (
        <JoinCorners onJoin={() => merger.start(targets, { joinCloseCorners: true })} />
      )}
      {parts?.status === "ok" && <LowerLodNote parts={parts.parts} />}
      {parts?.status === "ok" && (
        <form
          className="fields"
          aria-label={`Merged ${what}`}
          onSubmit={(event) => {
            event.preventDefault();
            void merger.add();
          }}
        >
          <fieldset className="value-fields">
            <legend>Keeps the object ID</legend>
            {targets.map((target, i) => (
              <label key={target.objectid} className="checkbox">
                <input
                  type="radio"
                  name="merge-continuing"
                  checked={merger.continuing === target.objectid}
                  onChange={() => merger.setContinuing(target.objectid)}
                />
                {target.objectid}
                <span className="muted"> · {parts.parts[i]?.footprint.area.toFixed(1)} m²</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="value-fields">
            <legend>Roof</legend>
            {ROOFS.map((roof) => (
              <label key={roof.type} className="checkbox" title={roof.hint}>
                <input
                  type="radio"
                  name="merged-roof"
                  checked={shape.roof === roof.type}
                  onChange={() => merger.setShape({ roof: roof.type })}
                />
                {roof.label}
                <span className="muted"> · {roof.hint}</span>
              </label>
            ))}
          </fieldset>
          <Metres
            label={shape.roof === "flat" ? "Height" : "Eaves height"}
            hint="Above the ground of the one that continues."
            value={shape.eaves}
            onChange={(eaves) => merger.setShape({ eaves })}
          />
          {shape.roof !== "flat" && (
            <Metres
              label="Ridge height"
              hint="Above the ground; higher than the eaves."
              value={shape.ridge}
              onChange={(ridge) => merger.setShape({ ridge })}
            />
          )}
          {(shape.roof === "gable" || shape.roof === "shed") && (
            <RidgeChoice
              roof={shape.roof}
              across={shape.ridgeAcross}
              onChange={(ridgeAcross) => merger.setShape({ ridgeAcross })}
            />
          )}
          <ToolProblems problems={merger.built?.ok === false ? merger.built.problems : []} />
          <ToolActions
            replacing={replacing}
            ready={merger.built?.ok === true}
            onCancel={merger.cancel}
          />
        </form>
      )}
      {parts?.status !== "ok" && (
        <div className="editor-actions">
          <button type="button" className="link-button" onClick={merger.cancel}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
