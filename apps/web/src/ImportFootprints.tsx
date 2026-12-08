/**
 * Importing building footprints from a GeoJSON file (docs/architecture/footprint-import.md):
 * see which polygons can become buildings, choose their height (a property of the file or one
 * value) and the ground, and get a draft change set of LoD 1 buildings sourced from the file.
 * Nothing is written before the person says so.
 */
import { collectCreations, type NewFeature } from "@epsq/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import type { ChangeSetView } from "./api-types.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { postForm } from "./ImportPackage.tsx";

interface Inspection {
  readonly name: string;
  readonly crs: string;
  readonly footprints: readonly {
    readonly index: number;
    readonly label: string;
    readonly area: number;
    readonly numbers: Readonly<Record<string, number>>;
    readonly ground?: number;
  }[];
  readonly skipped: readonly {
    readonly index: number;
    readonly label: string;
    readonly problem: string;
  }[];
  /** The ground height of the features already where the footprints go. */
  readonly ground?: number;
}

/** "One value" or the name of a numeric property of the file. */
const ONE_VALUE = "";

const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
const metres = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })} m`;

export function FootprintPanel(props: {
  readonly file: File;
  readonly onClose: () => void;
  readonly onShow: (feature: NewFeature) => void;
  /** Read the file as a map layer instead (ADR-0022). */
  readonly onAsLayer?: () => void;
}) {
  const editing = useEditing();
  const heading = useRef<HTMLHeadingElement>(null);
  const [inspection, setInspection] = useState<Inspection>();
  const [problem, setProblem] = useState<{ message: string; details: readonly string[] }>();
  const [excluded, setExcluded] = useState<ReadonlySet<number>>(new Set());
  const [heightFrom, setHeightFrom] = useState(ONE_VALUE);
  const [height, setHeight] = useState("10");
  const [ground, setGround] = useState("");
  const [intent, setIntent] = useState("");
  const [busy, setBusy] = useState(false);
  const { file } = props;
  usePendingActivity(
    "Inspecting the footprint file",
    inspection === undefined && problem === undefined,
  );
  usePendingActivity("Importing footprints", busy);

  useEffect(() => heading.current?.focus(), []);

  useEffect(() => {
    let current = true;
    const body = new FormData();
    body.set("file", file);
    void postForm<Inspection>("/imports/footprints/inspect", body).then((answer) => {
      if (!current) return;
      if (!answer.ok) {
        setProblem(answer);
        return;
      }
      setInspection(answer.data);
      setIntent(`Import footprints from ${answer.data.name}`);
      if (answer.data.ground !== undefined) setGround(answer.data.ground.toFixed(2));
    });
    return () => {
      current = false;
    };
  }, [file]);

  const footprints = inspection?.footprints ?? [];
  /** Numeric properties with the range of their values, as height candidates. */
  const properties = useMemo(() => {
    const ranges = new Map<string, { min: number; max: number; count: number }>();
    for (const f of footprints) {
      for (const [name, value] of Object.entries(f.numbers)) {
        const r = ranges.get(name);
        ranges.set(name, {
          min: Math.min(r?.min ?? value, value),
          max: Math.max(r?.max ?? value, value),
          count: (r?.count ?? 0) + 1,
        });
      }
    }
    return [...ranges.entries()];
  }, [footprints]);

  const oneHeight = num(height);
  const groundValue = num(ground);
  const needsGround = footprints.some((f) => f.ground === undefined);
  /** The height and ground a footprint would get, or why it cannot be imported as chosen. */
  const planOf = (f: Inspection["footprints"][number]) => {
    const h = heightFrom === ONE_VALUE ? oneHeight : f.numbers[heightFrom];
    const g = f.ground ?? groundValue;
    if (h === undefined) return { problem: `no ${heightFrom}` };
    if (!(h > 0)) return { problem: "no height above 0" };
    if (!Number.isFinite(g)) return { problem: "no ground height" };
    return { height: h, ground: g };
  };
  const chosen = footprints.filter((f) => !excluded.has(f.index) && "height" in planOf(f));

  async function importChosen() {
    setBusy(true);
    setProblem(undefined);
    const body = new FormData();
    body.set("file", file);
    body.set("intent", intent);
    body.set(
      "mapping",
      JSON.stringify({
        include: chosen.map((f) => f.index),
        height: heightFrom === ONE_VALUE ? { value: oneHeight } : { property: heightFrom },
        ...(Number.isFinite(groundValue) ? { ground: groundValue } : {}),
      }),
    );
    const answer = await postForm<ChangeSetView & { created: string[] }>(
      "/imports/footprints",
      body,
    );
    setBusy(false);
    if (!answer.ok) {
      setProblem(answer);
      return;
    }
    editing.openChangeSet(answer.data.changeSet.id);
    const first = [...collectCreations(answer.data.changeSet.operations).values()][0];
    if (first !== undefined) props.onShow(first);
    props.onClose();
  }

  return (
    <section
      className="import-panel"
      aria-labelledby="import-title"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        props.onClose();
      }}
    >
      <header className="import-header">
        <h3 id="import-title" ref={heading} tabIndex={-1}>
          Import footprints
        </h3>
        <button type="button" className="button" onClick={props.onClose}>
          Cancel
        </button>
      </header>
      <p className="muted">
        {file.name}
        {inspection !== undefined && ` · ${inspection.crs}`}
      </p>
      {props.onAsLayer !== undefined && (
        <button type="button" className="link-button" onClick={props.onAsLayer}>
          Add it as a map layer instead
        </button>
      )}

      {problem !== undefined && (
        <div className="import-problem" role="alert">
          <p>{problem.message}</p>
          {problem.details.length > 0 && (
            <ul>
              {problem.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {inspection === undefined && problem === undefined && (
        <p className="muted">Reading the file…</p>
      )}

      {inspection !== undefined && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void importChosen();
          }}
        >
          <p>
            Each polygon becomes a building at <Term topic="lod">LoD 1</Term>: a block with a flat
            roof, as high as you say.
          </p>
          {inspection.skipped.length > 0 && (
            <details className="inspector-more">
              <summary>
                {inspection.skipped.length === 1
                  ? "1 feature cannot be imported"
                  : `${inspection.skipped.length} features cannot be imported`}
              </summary>
              <ul className="import-skipped">
                {inspection.skipped.map((s) => (
                  <li key={s.index}>
                    <strong>{s.label}</strong> <span className="muted">{s.problem}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div className="import-fields">
            <label>
              <span className="muted">Height of each building</span>
              <select
                className="input"
                value={heightFrom}
                onChange={(e) => setHeightFrom(e.target.value)}
              >
                <option value={ONE_VALUE}>The same for all</option>
                {properties.map(([name, r]) => (
                  <option key={name} value={name}>
                    From “{name}” (
                    {r.min === r.max ? metres(r.min) : `${metres(r.min)}–${metres(r.max)}`}
                    {r.count < footprints.length && `, ${r.count} of ${footprints.length}`})
                  </option>
                ))}
              </select>
            </label>
            {heightFrom === ONE_VALUE && (
              <label>
                <span className="muted">Metres</span>
                <input
                  className="input"
                  type="number"
                  step="any"
                  min="0"
                  value={height}
                  required
                  onChange={(e) => setHeight(e.target.value)}
                />
              </label>
            )}
          </div>
          {needsGround && (
            <label className="import-intent">
              <span className="muted">Ground height (m)</span>
              <input
                className="input"
                type="number"
                step="any"
                value={ground}
                required
                onChange={(e) => setGround(e.target.value)}
              />
              <span className="muted">
                {inspection.ground !== undefined
                  ? "Suggested from the features nearby."
                  : "Nothing is modelled nearby: enter the terrain height."}
                {footprints.some((f) => f.ground !== undefined) &&
                  " Polygons with heights in the file use their own."}
              </span>
            </label>
          )}

          <fieldset className="import-list">
            <legend>
              {footprints.length === 1 ? "1 footprint" : `${footprints.length} footprints`}
            </legend>
            <ul>
              {footprints.map((f) => {
                const plan = planOf(f);
                return (
                  <li key={f.index}>
                    <label className="import-include">
                      <input
                        type="checkbox"
                        checked={!excluded.has(f.index) && "height" in plan}
                        disabled={!("height" in plan)}
                        onChange={(e) =>
                          setExcluded((all) => {
                            const next = new Set(all);
                            if (e.target.checked) next.delete(f.index);
                            else next.add(f.index);
                            return next;
                          })
                        }
                      />
                      <span>{f.label}</span>
                      <span className="muted">
                        {Math.round(f.area).toLocaleString()} m² ·{" "}
                        {"height" in plan ? metres(plan.height) : plan.problem}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          <label className="import-intent">
            <span className="muted">What is this import for?</span>
            <input
              className="input"
              value={intent}
              onChange={(e) => setIntent(e.target.value)}
              required
            />
          </label>
          <p className="muted">
            This opens a new <Term topic="change-set">change set</Term> with the file as its source.
            Nothing is committed until you review it and commit.
          </p>
          <div className="import-actions">
            <button type="submit" className="button primary" disabled={busy || chosen.length === 0}>
              {chosen.length === 1 ? "Import 1 building" : `Import ${chosen.length} buildings`}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
