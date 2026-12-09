import {
  areaProperty,
  BUILDING_PARTS,
  buildingPartSideHeight,
  isRectangle,
  squareUp,
  type Vec2,
} from "@epsq/geometry";
import { label } from "@epsq/schema";
import { useEffect } from "react";
import { useResource } from "./api.ts";
import { type Command, shortcutLabel } from "./commands.tsx";
import { useEditing } from "./editing.tsx";
import { CityGmlName, Term } from "./help.tsx";
import type { Builder } from "./new-feature.tsx";
import { PointPanel } from "./new-object.tsx";
import { ToolPreparation } from "./ToolPreparation.tsx";
import type { RoofType } from "./tool-inputs.ts";
import {
  GroundNote,
  Metres,
  RidgeChoice,
  ToolActions,
  ToolHeader,
  ToolProblems,
} from "./tool-parts.tsx";

export const ROOFS: readonly {
  readonly type: RoofType;
  readonly label: string;
  readonly hint: string;
}[] = [
  { type: "flat", label: "Flat", hint: "One level roof at the given height." },
  { type: "shed", label: "Shed", hint: "One slope, low along the longest wall." },
  { type: "gable", label: "Gable", hint: "Two slopes meeting at a ridge." },
  { type: "hip", label: "Hip", hint: "Four slopes; a pyramid over a square." },
];

/** The flow's panel in the inspector column while a feature is drawn or shaped. */
export function NewFeaturePanel(props: {
  readonly builder: Builder;
  /** Select a current feature by objectid, such as a building's base to classify. */
  readonly onSelect: (objectid: string) => void;
}) {
  const { builder } = props;
  if (builder.stage === "idle") return null;
  if (builder.stage === "checking") {
    return <BuildingPartPreparation builder={builder} onSelect={props.onSelect} />;
  }
  switch (builder.maker.kind) {
    case "building":
      return <NewBuildingPanel builder={builder} />;
    case "area":
      return <NewAreaPanel builder={builder} />;
    default:
      return <PointPanel builder={builder} />;
  }
}

/**
 * While the building-parts tool checks the selected building: the check, or what stops it.
 * A building that can take a part goes straight to drawing its footprint.
 */
function BuildingPartPreparation(props: {
  readonly builder: Builder;
  readonly onSelect: (objectid: string) => void;
}) {
  const { assembly, assemblySource: source, cancel } = props.builder;
  const result = source?.status === "ok" ? source.data : undefined;
  const properties = result?.ok === false ? result.properties : undefined;
  const remedy = result?.ok === false ? result.remedy : undefined;
  return (
    <section
      className="new-building tool-preparation"
      aria-labelledby="building-part-preparation-title"
    >
      <ToolHeader
        id="building-part-preparation-title"
        className={partClassOf(props.builder)}
        replacing={false}
        verb="Add"
        step="Selected building"
      />
      <p className="muted">
        <code>{assembly?.target?.objectid}</code>
      </p>
      <ToolPreparation
        source={source}
        checking="Checking the building’s stored geometry…"
        blockedDetails={
          <>
            {properties !== undefined && (
              <ul>
                {properties.map((name) => (
                  <li key={name}>
                    {label(name)} · <code>{name}</code>
                  </li>
                ))}
              </ul>
            )}
            {remedy === undefined && (
              <p className="muted">
                Choose <strong>Back to selection</strong>: <strong>Structure and shape</strong> in
                the building’s inspector lists its geometries, and{" "}
                <strong>Check the geometry</strong> there outlines its defects in the 3D view. To
                try another building, select it and press <kbd>J</kbd>.
              </p>
            )}
            {remedy?.kind === "none" && (
              <p className="muted">
                It is probably not a building standing on the ground, such as a bridge recorded as
                one: its attributes and surfaces can still be edited, but it cannot take parts. To
                try another building, select it and press <kbd>J</kbd>.
              </p>
            )}
            {remedy?.kind === "classify-base" && (
              <div className="editor-actions">
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    cancel();
                    props.onSelect(remedy.base);
                  }}
                >
                  Select its base
                </button>
                <span className="muted">
                  then give it the ground <Term topic="surface-class">surface class</Term> from the
                  tool bar.
                </span>
              </div>
            )}
          </>
        }
        onCancel={cancel}
      />
    </section>
  );
}

/** X: draw a rectangle from a side, or draw freely again; only before the third corner. */
export function rectangleToggle(builder: Builder): Command {
  return {
    name: builder.rectangle ? "Draw freely" : "Draw a rectangle",
    key: "x",
    unavailable:
      builder.corners.length > 2 ? "A rectangle starts from its first two corners." : undefined,
    run: () => builder.setRectangle(!builder.rectangle),
  };
}

/** The outline step of the outline tools: what to click, and how to finish. */
function OutlineStep(props: { readonly builder: Builder; readonly outline: string }) {
  const { builder } = props;
  const rectangle = rectangleToggle(builder);
  return (
    <>
      <p className="muted">
        Click the corners of the {props.outline} in the 3D view; its guide shows the keys that help.
        Dots and dashed lines show nearby snap targets.
      </p>
      <label className="checkbox" title={rectangle.unavailable}>
        <input
          type="checkbox"
          checked={builder.rectangle}
          disabled={rectangle.unavailable !== undefined}
          aria-keyshortcuts="X"
          onChange={rectangle.run}
        />
        Rectangle <kbd className="shortcut">{shortcutLabel(rectangle)}</kbd>
      </label>
      <div className="editor-actions">
        <button
          type="button"
          className="button primary"
          disabled={builder.corners.length < 3}
          onClick={builder.finish}
        >
          Finish {props.outline}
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
  );
}

/** The class of the parts the tool adds: the selected construction's, else a new building's. */
function partClassOf(builder: Builder) {
  const source = builder.assemblySource;
  return source?.status === "ok" && source.data.ok
    ? source.data.snapshot.relation.part
    : BUILDING_PARTS.part;
}

function NewBuildingPanel(props: { readonly builder: Builder }) {
  const { builder } = props;
  const { stage, shape, footprint, assembly, assembled } = builder;
  const editing = useEditing();
  const rectangle = footprint !== undefined && isRectangle(footprint.points);
  const squarable =
    builder.sharedSide === undefined &&
    !rectangle &&
    squareUp(builder.corners.map((c): Vec2 => [c.crs[0], c.crs[1]])) !== undefined;
  const sharedSide = builder.sharedSide;
  const sharedHeight = sharedSide === undefined ? undefined : buildingPartSideHeight(sharedSide);
  const roofProblem = (type: RoofType) =>
    type === "flat"
      ? undefined
      : shape.lod === 1
        ? "LoD 1 buildings are blocks with flat roofs."
        : type === "hip" && !rectangle
          ? "A hip roof needs a rectangular footprint."
          : undefined;

  return (
    <section className="new-building" aria-labelledby="new-building-title">
      <ToolHeader
        id="new-building-title"
        className={assembly === undefined ? builder.maker.className : partClassOf(builder)}
        replacing={builder.replacing}
        {...(assembly?.target === undefined ? {} : { verb: "Add" })}
        step={stage === "drawing" ? "Footprint" : "Height and roof"}
      />
      {assembly !== undefined && (
        <p className="muted">
          {assembly.parts.length > 0 && (
            <>
              {assembly.parts.length} {assembly.parts.length === 1 ? "part ready" : "parts ready"} ·{" "}
            </>
          )}
          <Term topic="building-parts">Building parts help</Term>
        </p>
      )}
      {stage === "drawing" ? (
        <OutlineStep builder={builder} outline="footprint" />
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
              to allow a hip roof.
            </p>
          )}
          {assembly === undefined && (
            <fieldset className="value-fields">
              <legend>Level of detail</legend>
              {([2, 1] as const).map((lod) => (
                <label key={lod} className="checkbox">
                  <input
                    type="radio"
                    name="lod"
                    checked={shape.lod === lod}
                    onChange={() =>
                      builder.setShape({ lod, ...(lod === 1 ? { roof: "flat" } : {}) })
                    }
                  />
                  {lod === 2 ? "LoD 2 · walls and roof surfaces" : "LoD 1 · a block"}
                </label>
              ))}
            </fieldset>
          )}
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
            hint={
              sharedSide === undefined
                ? "Elevation of the building’s base. Where terrain covers the outline, its lowest height is suggested."
                : sharedHeight === undefined
                  ? `The shared edge runs from ${sharedSide.ends[0][2].toFixed(2)} to ${sharedSide.ends[1][2].toFixed(2)} m. Enter a base elevation.`
                  : `Shared edge on ${sharedSide.label} · base ${sharedHeight.toFixed(2)} m.`
            }
            value={shape.base}
            onChange={(base) => builder.setShape({ base })}
          />
          <GroundNote builder={builder} />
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
          {(shape.roof === "gable" || shape.roof === "shed") && (
            <RidgeChoice
              roof={shape.roof}
              across={shape.ridgeAcross}
              onChange={(ridgeAcross) => builder.setShape({ ridgeAcross })}
            />
          )}
          {assembly !== undefined && (
            <label
              className="checkbox"
              title="Use when the volumes meet across an imaginary boundary. Only their common surface is closed virtually."
            >
              <input
                type="checkbox"
                checked={assembly.virtual}
                onChange={(event) => builder.setVirtual(event.target.checked)}
              />
              Contacts are virtual divisions
            </label>
          )}
          <ToolProblems
            problems={[
              ...(builder.built?.ok === false ? builder.built.problems : []),
              ...(footprint === undefined && assembly !== undefined
                ? ["The snapped footprint is invalid. Redraw it with more space between corners."]
                : []),
              ...(assembled?.ok === false ? [assembled.problem] : []),
            ]}
          />
          <ToolActions
            replacing={builder.replacing}
            ready={assembly === undefined ? builder.built?.ok === true : assembled?.ok === true}
            onCancel={builder.cancel}
          >
            {shape.lod === 2 && (assembly !== undefined || !builder.replacing) && (
              <button
                type="button"
                className="button"
                disabled={
                  editing.busy ||
                  (assembly === undefined ? builder.built?.ok !== true : assembled?.ok !== true)
                }
                onClick={builder.stagePart}
              >
                Draw another part
              </button>
            )}
            <button type="button" className="button" onClick={builder.redraw}>
              Redraw footprint
            </button>
          </ToolActions>
        </form>
      )}
    </section>
  );
}

/** The area flow: the outline, then the height of the flat area and, nested, its LoD. */
function NewAreaPanel(props: { readonly builder: Builder }) {
  const { builder } = props;
  const { stage, shape, footprint, maker } = builder;
  const properties = useResource<{ readonly name: string }[]>(
    `/registry/classes/${encodeURIComponent(maker.className)}/properties`,
    "Loading property definitions",
  );
  // The LoDs the class can hold a multi-surface in, as the registry says: spaces such as
  // water have LoD 0, thematic surfaces such as land use LoD 1 to 3 (OGC 20-010 §6.4).
  const lods = ([0, 1, 2, 3] as const).filter(
    (lod) =>
      properties?.status === "ok" && properties.data.some((p) => p.name === areaProperty(lod)),
  );
  const lowest = lods[0];
  const { setShape } = builder;
  const fits = lods.includes(shape.areaLod);
  // An area starts at the lowest LoD its class has.
  useEffect(() => {
    if (lowest !== undefined && !fits) setShape({ areaLod: lowest });
  }, [lowest, fits, setShape]);

  return (
    <section className="new-building" aria-labelledby="new-area-title">
      <ToolHeader
        id="new-area-title"
        className={maker.className}
        replacing={builder.replacing}
        step={stage === "drawing" ? "Step 1 of 2 · Outline" : "Step 2 of 2 · Height"}
      />
      {stage === "drawing" ? (
        <OutlineStep builder={builder} outline="outline" />
      ) : (
        <form
          className="fields"
          aria-label="Height"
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
          <Metres
            label="Height"
            hint="Of the flat area; the lowest corner by default."
            value={shape.base}
            onChange={(base) => setShape({ base })}
          />
          <details className="inspector-more">
            <summary>Level of detail · LoD {shape.areaLod}</summary>
            <fieldset className="value-fields">
              <legend className="visually-hidden">Level of detail</legend>
              {lods.length === 0 && <p className="muted">Reading the class from the registry…</p>}
              {lods.map((lod) => (
                <label key={lod} className="checkbox">
                  <input
                    type="radio"
                    name="area-lod"
                    checked={shape.areaLod === lod}
                    onChange={() => setShape({ areaLod: lod })}
                  />
                  LoD {lod} <CityGmlName name={areaProperty(lod)} />
                </label>
              ))}
            </fieldset>
          </details>
          <ToolProblems problems={builder.built?.ok === false ? builder.built.problems : []} />
          <ToolActions
            replacing={builder.replacing}
            ready={builder.built?.ok === true && fits}
            onCancel={builder.cancel}
          >
            <button type="button" className="button" onClick={builder.redraw}>
              Redraw outline
            </button>
          </ToolActions>
        </form>
      )}
    </section>
  );
}
