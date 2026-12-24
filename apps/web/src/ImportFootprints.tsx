/**
 * Importing building footprints from a GeoJSON file (docs/architecture/imports.md):
 * see which polygons can become buildings, choose their height (a property of the file or one
 * value) and the ground, and get a draft change set of LoD 1 buildings sourced from the file.
 * Nothing is written before the person says so.
 */
import { useMemo, useState } from "react";
import { plural } from "./commit-summary.ts";
import {
  type DraftSender,
  FileImportPanel,
  type FileImportProps,
  ImportForm,
  Unimportable,
} from "./file-import.tsx";
import { Term } from "./help.tsx";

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

export function FootprintPanel(
  props: FileImportProps & {
    /** Read the file as a map layer instead (ADR-0022). */
    readonly onAsLayer: () => void;
  },
) {
  return (
    <FileImportPanel<Inspection>
      {...props}
      title="Import footprints"
      path="/imports/footprints"
      field="file"
      inspecting="Inspecting the footprint file"
      importing="Importing footprints"
      about={(inspection) => inspection.crs}
      instead={
        <button type="button" className="link-button" onClick={props.onAsLayer}>
          Add it as a map layer instead
        </button>
      }
    >
      {(inspection, draft) => <FootprintForm inspection={inspection} draft={draft} />}
    </FileImportPanel>
  );
}

function FootprintForm(props: { readonly inspection: Inspection; readonly draft: DraftSender }) {
  const { inspection } = props;
  const { footprints } = inspection;
  const [excluded, setExcluded] = useState<ReadonlySet<number>>(new Set());
  const [heightFrom, setHeightFrom] = useState(ONE_VALUE);
  const [height, setHeight] = useState("10");
  const [ground, setGround] = useState(inspection.ground?.toFixed(2) ?? "");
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

  return (
    <ImportForm
      draft={props.draft}
      intent={`Import footprints from ${inspection.name}`}
      action={`Import ${plural(chosen.length, "building")}`}
      ready={chosen.length > 0}
      mapping={() => ({
        include: chosen.map((f) => f.index),
        height: heightFrom === ONE_VALUE ? { value: oneHeight } : { property: heightFrom },
        ...(Number.isFinite(groundValue) ? { ground: groundValue } : {}),
      })}
    >
      <p className="support">
        Each polygon becomes a flat-roofed <Term topic="lod">LoD 1</Term> building.
      </p>
      <Unimportable
        items={inspection.skipped.map((s) => ({ key: s.index, name: s.label, problem: s.problem }))}
      />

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
    </ImportForm>
  );
}
