/**
 * Importing a CityGML 3.0 file (ADR-0038, docs/architecture/imports.md): see its features, its
 * CRS, the identifiers the model already has and the content EPSq does not keep, choose what to
 * import, and get a draft change set sourced from the file.
 */
import { type LeftOut, leftOutName } from "@epsq/core";
import { classLabel } from "@epsq/schema";
import { useState } from "react";
import { plural } from "./commit-summary.ts";
import {
  type DraftSender,
  FileImportPanel,
  type FileImportProps,
  ImportForm,
  Unimportable,
} from "./file-import.tsx";
import { Term } from "./help.tsx";

export const CITYGML_FILE = /\.(gml|xml)$/i;
export const CITYGML_ACCEPT = ".gml,.xml,application/gml+xml";

interface FeatureInFile {
  readonly objectid: string;
  readonly className: string;
  readonly name?: string;
  readonly contains: number;
  readonly problem?: string;
}

interface Inspection {
  readonly name: string;
  /** The CRS as the file names it. */
  readonly crs?: string;
  readonly crsMatch: "same" | "other" | "unknown";
  readonly databaseCrs: string;
  readonly features: readonly FeatureInFile[];
  readonly leftOut: readonly LeftOut[];
  /** Most features one import takes. */
  readonly limit: number;
}

const nameOf = (f: FeatureInFile) => f.name ?? f.objectid;

export function CityGmlPanel(props: FileImportProps) {
  return (
    <FileImportPanel<Inspection>
      {...props}
      title="Import CityGML"
      path="/imports/citygml"
      field="file"
      inspecting="Inspecting the CityGML file"
      importing="Importing CityGML"
      about={(inspection) => inspection.crs ?? "no CRS named"}
    >
      {(inspection, draft) => <CityGmlForm inspection={inspection} draft={draft} />}
    </FileImportPanel>
  );
}

function CityGmlForm(props: { readonly inspection: Inspection; readonly draft: DraftSender }) {
  const { inspection, draft } = props;
  const { crsMatch, databaseCrs, limit } = inspection;
  const importable = inspection.features.filter((f) => f.problem === undefined);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(importable.slice(0, limit).map((f) => f.objectid)),
  );
  const [confirmed, setConfirmed] = useState(false);
  const choose = (objectid: string, include: boolean) =>
    setChosen((all) => {
      const next = new Set(all);
      if (include) next.add(objectid);
      else next.delete(objectid);
      return next;
    });

  if (crsMatch === "other") {
    return (
      <div className="import-problem" role="alert">
        <p>
          The file is in {inspection.crs}, the model in {databaseCrs}.
        </p>
        <p>Reproject the file to the model’s CRS, then import it.</p>
      </div>
    );
  }
  const refused = (
    <Unimportable
      items={inspection.features.flatMap((f) =>
        f.problem === undefined ? [] : [{ key: f.objectid, name: nameOf(f), problem: f.problem }],
      )}
      open={importable.length === 0}
    />
  );
  if (importable.length === 0) return refused;
  return (
    <ImportForm
      draft={draft}
      intent={`Import ${inspection.name}`}
      action={`Import ${plural(chosen.size, "feature")}`}
      ready={chosen.size > 0 && chosen.size <= limit && (crsMatch === "same" || confirmed)}
      mapping={() => ({
        include: [...chosen],
        ...(crsMatch === "unknown" ? { crs: databaseCrs } : {}),
      })}
    >
      {crsMatch === "unknown" && (
        <label className="import-include">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          <span>
            Its coordinates are in {databaseCrs}, the model’s <Term topic="crs">CRS</Term>
          </span>
        </label>
      )}
      {refused}
      {inspection.leftOut.length > 0 && (
        <details className="inspector-more" open>
          <summary>Not imported as in the file</summary>
          <ul className="import-skipped">
            {inspection.leftOut.map((entry) => (
              <li key={`${entry.what} ${entry.why}`}>
                <strong>{leftOutName(entry)}</strong>{" "}
                <span className="muted">
                  {entry.count.toLocaleString()} · {entry.why}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {importable.length > limit && (
        <p className="support">
          One import takes {limit.toLocaleString()} features, so that you can review it. Commit
          these, then open the file again for the rest.
        </p>
      )}
      <fieldset className="import-list">
        <legend>{plural(importable.length, "feature")}</legend>
        <ul>
          {importable.map((f) => (
            <li key={f.objectid}>
              <label className="import-include">
                <input
                  type="checkbox"
                  checked={chosen.has(f.objectid)}
                  onChange={(e) => choose(f.objectid, e.target.checked)}
                />
                <span>{nameOf(f)}</span>
                <span className="muted">
                  {classLabel(f.className)}
                  {f.contains > 0 && ` · ${f.contains.toLocaleString()} inside`}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
    </ImportForm>
  );
}
