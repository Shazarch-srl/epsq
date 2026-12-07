/**
 * Panels of the tools that place a feature at a point (docs/ux/revision-plan-2.md, "Tools for
 * more classes"): a tree or plant, a piece of city furniture, another object. Step 1 is a
 * click on the ground; step 2 its sizes, from a preset; after Add the tool places the next.
 */
import { presetsOf } from "./makers.ts";
import type { Builder } from "./new-feature.tsx";
import {
  Choice,
  GroundNote,
  Metres,
  Presets,
  ToolActions,
  ToolHeader,
  ToolProblems,
} from "./tool-parts.tsx";

export function PointPanel(props: { readonly builder: Builder }) {
  const { builder } = props;
  const { maker, shape, stage } = builder;
  const set = builder.setShape;
  const problems = builder.built?.ok === false ? builder.built.problems : [];
  const presets = presetsOf(maker);
  const tree = maker.kind === "tree";

  return (
    <section className="new-building" aria-labelledby="new-point-title">
      <ToolHeader
        id="new-point-title"
        className={maker.className}
        replacing={builder.replacing}
        step={stage === "drawing" ? "Step 1 of 2 · Where it stands" : "Step 2 of 2 · Size"}
      />
      {stage === "drawing" ? (
        <>
          <p className="muted">
            Click the ground where {tree ? "the trunk stands" : "it stands"}. After you add it, the
            tool stays on, so you can place the next one; Esc stops.
            {builder.placed > 0 && ` ${builder.placed} placed so far.`}
          </p>
          <div className="editor-actions">
            <button type="button" className="link-button" onClick={builder.cancel}>
              {builder.placed > 0 ? "Done" : "Cancel"}
            </button>
          </div>
        </>
      ) : (
        <form
          className="fields"
          aria-label="Size"
          onSubmit={(event) => {
            event.preventDefault();
            void builder.add();
          }}
        >
          {presets.length > 0 && (
            <Presets presets={presets} shape={shape} onChoose={(p) => set(p.fields)} />
          )}
          {tree ? (
            <>
              <Choice
                legend="Crown"
                name="crown"
                value={shape.crownForm}
                options={[
                  { value: "round", label: "Round", icon: "tree" },
                  { value: "conical", label: "Conical", icon: "conifer" },
                ]}
                onChange={(crownForm) => set({ crownForm })}
              />
              <Metres
                label="Height"
                hint="From the ground to the top."
                value={shape.height}
                onChange={(height) => set({ height })}
              />
              <Metres
                label="Crown diameter"
                hint="Across the widest part."
                value={shape.crown}
                onChange={(crown) => set({ crown })}
              />
              <Metres
                label="Trunk diameter"
                hint="At chest height."
                value={shape.trunk}
                onChange={(trunk) => set({ trunk })}
              />
            </>
          ) : (
            <>
              <Choice
                legend="Shape"
                name="form"
                value={shape.form}
                options={[
                  { value: "box", label: "Box", icon: "box" },
                  { value: "post", label: "Post", icon: "post" },
                ]}
                onChange={(form) => set({ form })}
              />
              {shape.form === "box" ? (
                <>
                  <Metres
                    label="Width"
                    hint="Along its front."
                    value={shape.width}
                    onChange={(width) => set({ width })}
                  />
                  <Metres
                    label="Depth"
                    hint="Front to back."
                    value={shape.depth}
                    onChange={(depth) => set({ depth })}
                  />
                </>
              ) : (
                <Metres
                  label="Diameter"
                  hint="Across."
                  value={shape.diameter}
                  onChange={(diameter) => set({ diameter })}
                />
              )}
              <Metres
                label="Height"
                hint="Above the ground."
                value={shape.height}
                onChange={(height) => set({ height })}
              />
              {shape.form === "box" && (
                <Metres
                  label="Turned"
                  hint="Counter-clockwise from east."
                  unit="°"
                  value={shape.rotation}
                  onChange={(rotation) => set({ rotation })}
                />
              )}
            </>
          )}
          <details className="inspector-more">
            <summary>Ground height · {Number(shape.base).toFixed(2)} m</summary>
            <Metres
              label="Ground height"
              hint="Where it was clicked."
              value={shape.base}
              onChange={(base) => set({ base })}
            />
            <GroundNote builder={builder} />
          </details>
          <ToolProblems problems={problems} />
          <ToolActions
            replacing={builder.replacing}
            ready={builder.built?.ok === true}
            onCancel={builder.cancel}
          >
            <button type="button" className="button" onClick={builder.redraw}>
              Place again
            </button>
          </ToolActions>
        </form>
      )}
    </section>
  );
}
