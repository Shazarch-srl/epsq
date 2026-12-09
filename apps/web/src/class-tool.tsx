/**
 * Change the class: one tool for what is selected, a surface of a construction (ADR-0017) or
 * a whole construction (ADR-0028). Starting one closes the other.
 */
import type { FeatureDetail, FeatureSummary, NewFeature } from "@epsq/core";
import { SURFACE_CLASSES } from "@epsq/geometry";
import { useClassChecks } from "./class-checks.ts";
import { editRefusal, useEditing } from "./editing.tsx";
import { type FeatureClasser, FeatureClassPanel, useFeatureClasser } from "./feature-classes.tsx";
import {
  type SurfaceClasser,
  SurfaceClassPanel,
  type SurfaceClassTarget,
  useSurfaceClasser,
} from "./surface-classes.tsx";

/** A surface with the construction it bounds, or a whole construction. */
export type ClassTarget = SurfaceClassTarget | FeatureSummary;

export interface Classer {
  readonly surface: SurfaceClasser;
  readonly feature: FeatureClasser;
  readonly target: ClassTarget | undefined;
  readonly read: SurfaceClasser["read"] | FeatureClasser["read"];
  readonly built:
    | { readonly ok: true }
    | { readonly ok: false; readonly problems: readonly string[] }
    | undefined;
  /** The construction's new tree to draw in its place, while a surface's class changes. */
  readonly preview: NewFeature | undefined;
  start(target: ClassTarget): void;
  cancel(): void;
  add(): Promise<void>;
}

export function useClasser(): Classer {
  const surface = useSurfaceClasser();
  const feature = useFeatureClasser();
  const active = feature.target === undefined ? surface : feature;
  return {
    surface,
    feature,
    target: active.target,
    read: active.read,
    built: active.built,
    preview: surface.preview,
    start(target) {
      if ("surface" in target) {
        feature.cancel();
        surface.start(target);
      } else {
        surface.cancel();
        feature.start(target);
      }
    },
    cancel: active.cancel,
    add: active.add,
  };
}

/**
 * How the inspector starts the class change of the feature it shows, a change set asked for
 * first when none is open, and why it cannot start now; undefined when its class cannot change
 * here: an earlier version, or neither a boundary surface of a construction nor a construction
 * that can take another class.
 */
export function useClassChange(
  classer: Pick<Classer, "start">,
  feature: FeatureDetail | undefined,
  onNeedChangeSet: (purpose: string, then: () => void) => void,
): { readonly run: () => void; readonly unavailable: string | undefined } | undefined {
  const checks = useClassChecks();
  const editing = useEditing();
  if (feature === undefined || feature.provenance.terminationDate !== undefined) return undefined;
  const owner = feature.ancestors.at(-1);
  const target =
    owner === undefined
      ? checks.changeClass(feature.className) === undefined
        ? feature
        : undefined
      : SURFACE_CLASSES.includes(feature.className)
        ? { surface: feature, owner }
        : undefined;
  if (target === undefined) return undefined;
  const start = () => classer.start(target);
  return {
    run: () => (editing.canEdit ? start() : onNeedChangeSet("A class change", start)),
    unavailable: editRefusal(editing, "a class change"),
  };
}

/** The panel of the class change under way, in the inspector column. */
export function ClassPanel(props: { readonly classer: Classer }) {
  const { surface, feature } = props.classer;
  return feature.target === undefined ? (
    <SurfaceClassPanel classer={surface} />
  ) : (
    <FeatureClassPanel classer={feature} />
  );
}
