/**
 * Give a selected boundary surface of a building or part another class (ADR-0017), for data
 * that classifies it wrongly: a bridge's underside read as a wall, say. The surface ends and a
 * new one of the chosen class takes its polygons; the change set holds one `reshape-feature`
 * of the building or part, and each surface changed later joins it.
 */
import {
  collectSurfaceClasses,
  type FeatureSummary,
  type NewFeature,
  SURFACE_CLASS_CHANGE,
} from "@epsq/core";
import { classifySurfaces, type Shell3, SURFACE_CLASSES } from "@epsq/geometry";
import { classLabel, faceOf } from "@epsq/schema";
import { useCallback, useMemo, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { get } from "./api.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import {
  Choice,
  pendingReshape,
  RESHAPED_ANOTHER_WAY,
  ToolActions,
  ToolHeader,
  ToolProblems,
} from "./tool-parts.tsx";

/** The surface whose class changes, and the building or part it bounds. */
export interface SurfaceClassTarget {
  readonly surface: FeatureSummary;
  readonly owner: FeatureSummary;
}

export interface SurfaceClasser {
  readonly target: SurfaceClassTarget | undefined;
  /** The owner's boundary surfaces as stored, or why they cannot be read. */
  readonly read:
    | { readonly status: "loading" }
    | { readonly status: "ok"; readonly shell: Shell3 }
    | { readonly status: "error"; readonly message: string }
    | undefined;
  /** The class chosen for the surface; undefined until one is. */
  readonly className: string | undefined;
  readonly built:
    | { readonly ok: true; readonly feature: NewFeature }
    | { readonly ok: false; readonly problems: string[] }
    | undefined;
  /** The owner's new tree to draw in its place, while the tool is open. */
  readonly preview: NewFeature | undefined;
  start(target: SurfaceClassTarget): void;
  choose(className: string): void;
  cancel(): void;
  add(): Promise<void>;
}

export function useSurfaceClasser(): SurfaceClasser {
  const editing = useEditing();
  const [target, setTarget] = useState<SurfaceClassTarget>();
  const [read, setRead] = useState<SurfaceClasser["read"]>();
  const [chosen, setChosen] = useState<string>();
  usePendingActivity("Loading the surfaces for a class change", read?.status === "loading");

  // The classes this change set already gave the owner's surfaces; the new one joins them.
  const operations = editing.open?.changeSet.operations;
  const pending = useMemo(() => {
    if (target === undefined || operations === undefined) return undefined;
    const tree = pendingReshape(operations, target.owner.objectid, SURFACE_CLASS_CHANGE.tool);
    if (tree === "other") return "other" as const;
    return collectSurfaceClasses(operations).get(target.owner.objectid);
  }, [target, operations]);
  const given =
    target === undefined || pending === "other" ? undefined : pending?.get(target.surface.objectid);
  const className = chosen ?? given;

  const start = useCallback((next: SurfaceClassTarget) => {
    setTarget(next);
    setChosen(undefined);
    setRead({ status: "loading" });
    void get<Shell3>(`/features/${next.owner.id}/shell`).then((answer) =>
      setRead(
        answer.ok
          ? { status: "ok", shell: answer.data }
          : { status: "error", message: `Could not read its surfaces: ${answer.message}` },
      ),
    );
  }, []);

  const built = useMemo(():
    | { readonly ok: true; readonly feature: NewFeature; readonly classes: Map<string, string> }
    | { readonly ok: false; readonly problems: string[] }
    | undefined => {
    if (target === undefined || read?.status !== "ok" || className === undefined) return undefined;
    if (pending === "other") return { ok: false, problems: [RESHAPED_ANOTHER_WAY] };
    const classes = new Map(pending);
    classes.set(target.surface.objectid, className);
    const result = classifySurfaces({
      objectid: target.owner.objectid,
      className: target.owner.className,
      shell: read.shell,
      classes,
      newId: () => `epsq-${crypto.randomUUID()}`,
    });
    return result.ok
      ? { ok: true, feature: result.feature, classes }
      : { ok: false, problems: result.problems.map((p) => p.message) };
  }, [target, read, className, pending]);

  const cancel = useCallback(() => {
    setTarget(undefined);
    setRead(undefined);
    setChosen(undefined);
  }, []);

  return {
    target,
    read,
    className,
    built,
    preview: built?.ok === true ? built.feature : undefined,
    start,
    choose: setChosen,
    cancel,
    async add() {
      if (built?.ok !== true) return;
      const inputs = { classes: Object.fromEntries(built.classes) };
      const generator = { ...SURFACE_CLASS_CHANGE, inputs };
      if (await editing.reshapeFeature(built.feature, generator)) cancel();
    },
  };
}

/** The tool's panel in the inspector column. */
export function SurfaceClassPanel(props: { readonly classer: SurfaceClasser }) {
  const { classer } = props;
  const { target, read } = classer;
  const { open } = useEditing();
  if (target === undefined) return null;
  const replacing =
    open !== undefined &&
    pendingReshape(open.changeSet.operations, target.owner.objectid, SURFACE_CLASS_CHANGE.tool) !==
      undefined;
  const options = SURFACE_CLASSES.filter((c) => c !== target.surface.className).map((c) => ({
    value: c,
    label: classLabel(c),
    icon: faceOf(c).icon,
  }));
  return (
    <section className="new-building" aria-labelledby="surface-class-title">
      <ToolHeader
        id="surface-class-title"
        className={target.surface.className}
        replacing
        verb="Change the class of the"
        step={`A surface of ${target.owner.name ?? target.owner.objectid}`}
      />
      <p className="muted">
        A feature keeps its class for its whole life, so this surface ends and a new{" "}
        <Term topic="surface-class">surface of the chosen class</Term>, with a new object ID, takes
        its polygons. The other surfaces keep theirs.
      </p>
      {read?.status === "loading" && <p className="muted">Reading its surfaces…</p>}
      {read?.status === "error" && <ToolProblems problems={[read.message]} />}
      {read?.status === "ok" && (
        <form
          className="fields"
          aria-label="New class"
          onSubmit={(event) => {
            event.preventDefault();
            void classer.add();
          }}
        >
          <Choice
            legend="New class"
            name="surface-class"
            value={classer.className ?? ""}
            options={options}
            onChange={classer.choose}
          />
          <ToolProblems problems={classer.built?.ok === false ? classer.built.problems : []} />
          <ToolActions
            replacing={replacing}
            ready={classer.built?.ok === true}
            onCancel={classer.cancel}
          />
        </form>
      )}
      {read?.status !== "ok" && (
        <div className="editor-actions">
          <button type="button" className="link-button" onClick={classer.cancel}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
