/**
 * Parts every tool panel shares (docs/ux/guidelines.md, "Class first"): a header with the
 * class's face and the step, metre fields, presets, problems, and the actions that end a step.
 */
import { collectReshapes, collectTrees, type NewFeature, type Operation } from "@epsq/core";
import {
  type ExistingSurface,
  joinable,
  openingsOfTree,
  type PartShape,
  type ReadOptions,
  readPart,
  type Shell3,
  type StandingOpening,
  standingOpenings,
} from "@epsq/geometry";
import { classLabel } from "@epsq/schema";
import { type ReactNode, useCallback, useRef } from "react";
import { get } from "./api.ts";
import { useEditing } from "./editing.tsx";
import { ClassTile } from "./face.tsx";
import { CityGmlName, Term } from "./help.tsx";
import { Icon, isIconName } from "./icons.tsx";
import { isPresetShape, type Preset } from "./makers.ts";
import type { Builder } from "./new-feature.tsx";
import { isPointKind, type Shape } from "./tool-inputs.ts";

/** Why a tool cannot go on with a feature the change set already reshapes with another tool. */
export const RESHAPED_ANOTHER_WAY =
  "This change set already reshapes it another way. Commit or remove that change first.";

/**
 * The tree the open change set gives `objectid`: the tree when `tool` made it, "other" when
 * another tool did, undefined when it reshapes it not at all.
 */
export function pendingReshape(
  operations: readonly Operation[],
  objectid: string,
  tool: string,
): NewFeature | "other" | undefined {
  const tree = collectTrees(operations).get(objectid);
  if (tree === undefined) return undefined;
  return tree.name === "reshape-feature" && tree.params.generator?.tool === tool
    ? tree.params.feature
    : "other";
}

/** "New tree or plant · Step 2 of 2 · Size", with the class's tile and CityGML name. */
export function ToolHeader(props: {
  readonly id: string;
  readonly className: string;
  readonly replacing: boolean;
  /** What the tool does, when it is more than making or reshaping: "Split", "Merge into one". */
  readonly verb?: string;
  readonly step: string;
}) {
  return (
    <header className="tool-header">
      <ClassTile className={props.className} size="md" />
      <div>
        <h3 id={props.id} className="feature-title">
          {props.verb ?? (props.replacing ? "Reshape" : "New")}{" "}
          {classLabel(props.className).toLowerCase()}
        </h3>
        <p className="muted">
          {props.step} <CityGmlName name={props.className} />
        </p>
      </div>
    </header>
  );
}

/** A length in metres (or another unit) as typed. */
export function Metres(props: {
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly unit?: string;
  /** Needed when two fields of one panel share a label. */
  readonly id?: string;
}) {
  const id = props.id ?? `metres-${props.label.toLowerCase().replace(/\s+/g, "-")}`;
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
        <span aria-hidden="true">{props.unit ?? "m"}</span>
      </span>
    </div>
  );
}

/** Typical sizes to start from; the one the fields hold is pressed. */
export function Presets(props: {
  readonly presets: readonly Preset[];
  readonly shape: Shape;
  readonly onChoose: (preset: Preset) => void;
}) {
  return (
    <fieldset className="presets">
      <legend>Start from</legend>
      {props.presets.map((preset) => (
        <button
          key={preset.name}
          type="button"
          className="preset"
          aria-pressed={isPresetShape(preset, props.shape)}
          onClick={() => props.onChoose(preset)}
        >
          <Icon name={isIconName(preset.icon) ? preset.icon : "object"} size={18} />
          {preset.name}
        </button>
      ))}
    </fieldset>
  );
}

/** Options shown as a row of choices, each with an icon. */
export function Choice<T extends string>(props: {
  readonly legend: string;
  readonly name: string;
  readonly value: T;
  readonly options: readonly { readonly value: T; readonly label: string; readonly icon: string }[];
  readonly onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>{props.legend}</legend>
      {props.options.map((option) => (
        <label key={option.value} className="choice-option">
          <input
            type="radio"
            name={props.name}
            checked={props.value === option.value}
            onChange={() => props.onChange(option.value)}
          />
          <Icon name={isIconName(option.icon) ? option.icon : "object"} size={18} />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

/** The four ways a shed roof faces, in quarter turns from the default. */
const SHED_FACES = [
  { ridgeAcross: false, slopeReversed: false, label: "Low along the longest wall" },
  { ridgeAcross: true, slopeReversed: false, label: "Low at one end" },
  { ridgeAcross: false, slopeReversed: true, label: "High along the longest wall" },
  { ridgeAcross: true, slopeReversed: true, label: "Low at the other end" },
] as const;

type Direction = Pick<Shape, "ridgeAcross" | "slopeReversed">;

/** Choose which way a gable or shed roof runs; nothing for a roof that has no direction. */
export function RoofDirection(props: {
  readonly shape: Pick<Shape, "roof"> & Direction;
  readonly onChange: (direction: Direction) => void;
  /** Needed when one panel has two choices. */
  readonly name?: string;
}) {
  const { roof, ridgeAcross, slopeReversed } = props.shape;
  if (roof === "shed") {
    const turn = SHED_FACES.findIndex(
      (f) => f.ridgeAcross === ridgeAcross && f.slopeReversed === slopeReversed,
    );
    // Every pair of the two flags is a face, so `turn` is always found.
    const at = (i: number) => SHED_FACES[i % SHED_FACES.length] as (typeof SHED_FACES)[number];
    const [face, next] = [at(turn), at(turn + 1)];
    return (
      <fieldset className="value-fields">
        <legend>Slope</legend>
        <div className="slope-turn">
          <span>{face.label}</span>
          <button
            type="button"
            className="button small turn-button"
            title={`Turn the slope a quarter: ${next.label.toLowerCase()}`}
            onClick={() =>
              props.onChange({ ridgeAcross: next.ridgeAcross, slopeReversed: next.slopeReversed })
            }
          >
            <Icon name="rotate" size={16} />
            Turn
          </button>
        </div>
      </fieldset>
    );
  }
  if (roof !== "gable") return null;
  return (
    <fieldset className="value-fields">
      <legend>Ridge</legend>
      {[
        { across: false, label: "Along the long side", hint: "gables on the short sides" },
        { across: true, label: "Across", hint: "gables on the long sides" },
      ].map((option) => (
        <label key={option.label} className="checkbox">
          <input
            type="radio"
            name={props.name ?? "ridge-direction"}
            checked={ridgeAcross === option.across}
            onChange={() => props.onChange({ ridgeAcross: option.across, slopeReversed: false })}
          />
          {option.label}
          <span className="muted"> · {option.hint}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function ToolProblems(props: { readonly problems: readonly string[] }) {
  if (props.problems.length === 0) return null;
  return (
    <ul className="bar-problem" role="alert">
      {[...new Set(props.problems)].map((p) => (
        <li key={p}>{p}</li>
      ))}
    </ul>
  );
}

type SurfaceRead =
  | { readonly ok: true; readonly part: PartShape }
  | { readonly ok: false; readonly message: string; readonly joinable: boolean };

/**
 * What the reshaping tools read of a current feature, or why they cannot read it: its surfaces
 * and its openings as they stand, those a reshape pending in the open change set gives it if
 * there is one, so the new shape carries them (ADR-0024).
 */
export function useSurfaceReader() {
  const { open } = useEditing();
  const live = open?.changeSet.status === "draft" || open?.changeSet.status === "validated";
  const operations = useRef(live ? open.changeSet.operations : undefined);
  operations.current = live ? open.changeSet.operations : undefined;
  return useCallback(
    async (
      target: { readonly id: number; readonly objectid: string },
      options: ReadOptions,
    ): Promise<SurfaceRead> => {
      const fail = (message: string): SurfaceRead => ({ ok: false, message, joinable: false });
      const read = await get<ExistingSurface[]>(`/features/${target.id}/surfaces`);
      if (!read.ok) return fail(`Could not read its surfaces: ${read.message}`);
      const surfaces = read.data;
      const pending = collectReshapes(operations.current ?? []).get(target.objectid);
      let openings: readonly StandingOpening[] | undefined =
        pending === undefined ? undefined : openingsOfTree(pending);
      if (openings === undefined && surfaces.some((s) => s.lod3 === true)) {
        const shell = await get<Shell3>(`/features/${target.id}/shell`);
        if (!shell.ok) return fail(`Could not read its openings: ${shell.message}`);
        const standing = standingOpenings(shell.data);
        if (!standing.ok) return fail(standing.problems.map((p) => p.message).join(" "));
        openings = standing.openings;
      }
      const part = readPart(surfaces, options, openings);
      return part.ok
        ? part
        : {
            ok: false,
            message: part.problems.map((p) => p.message).join(" "),
            joinable: joinable(part.problems),
          };
    },
    [],
  );
}

/** The choice to join footprint corners closer than 1 cm, when only they stop a tool. */
export function JoinCorners(props: { readonly onJoin: () => void }) {
  return (
    <div className="fields">
      <p className="muted">
        Join them? Each corner moves by less than 1 cm, onto the one before it, and the sliver of
        wall between them ends; the ground and the other walls keep their object IDs.
      </p>
      <div className="editor-actions">
        <button type="button" className="button" onClick={props.onJoin}>
          Join close corners
        </button>
      </div>
    </div>
  );
}

/** "Add to change set" (or "Update"), then the tool's other actions, then Cancel. */
export function ToolActions(props: {
  readonly replacing: boolean;
  readonly ready: boolean;
  readonly onCancel: () => void;
  readonly children?: ReactNode;
}) {
  const editing = useEditing();
  return (
    <div className="editor-actions">
      <button
        type="submit"
        className="button primary"
        disabled={!props.ready || editing.busy}
        aria-keyshortcuts="Enter"
      >
        {props.replacing ? "Update in change set" : "Add to change set"}
      </button>
      {props.children}
      <button type="button" className="link-button" onClick={props.onCancel}>
        Cancel
      </button>
    </div>
  );
}

/**
 * Where the ground height comes from when a terrain layer covers the outline (ADR-0021): the
 * layer and its lowest point along the outline, or at the point, with the way back to it.
 */
export function GroundNote(props: { readonly builder: Builder }) {
  const { ground, groundApplied, maker, useGround } = props.builder;
  if (ground === undefined) return null;
  const lowest = ground.lowest.toFixed(2);
  const along = isPointKind(maker.kind)
    ? "its height here"
    : `its lowest point along the outline (highest ${ground.highest.toFixed(2)} m)`;
  const datum =
    ground.layer.verticalSrid === undefined
      ? "of unknown vertical datum"
      : `in EPSG:${ground.layer.verticalSrid}`;
  return groundApplied ? (
    <p className="muted ground-note">
      From the <Term topic="terrain">terrain</Term> “{ground.layer.name}”: {along}, heights {datum}.
      Its file becomes a <Term topic="source">source</Term> of the change set.
    </p>
  ) : (
    <p className="muted ground-note">
      The terrain “{ground.layer.name}” gives {lowest} m.{" "}
      <button type="button" className="link-button" onClick={useGround}>
        Use it
      </button>
    </p>
  );
}

/** Says that rebuilding LoD 2 ends the lower LoD the parts have (ADR-0029); nothing otherwise. */
export function LowerLodNote(props: { readonly parts: readonly PartShape[] }) {
  const lower = props.parts.find((p) => p.lowerLod !== undefined)?.lowerLod;
  if (lower === undefined) return null;
  return <p className="support">LoD {lower} remains in the earlier version only.</p>;
}
