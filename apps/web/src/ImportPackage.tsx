/**
 * Importing a package from Blender (ADR-0008, docs/architecture/imports.md): pick the
 * file, see what each object would become, choose which to import and at what level of detail,
 * and get a draft change set sourced from the package. Nothing is written before the person
 * says so.
 */
import type { NewFeature } from "@epsq/core";
import { type ReactNode, useRef, useState } from "react";
import type { DefectLines, TerrainLayer } from "./api-types.ts";
import { plural } from "./commit-summary.ts";
import {
  type DraftSender,
  FileImportPanel,
  type FileImportProps,
  ImportForm,
} from "./file-import.tsx";
import { Term } from "./help.tsx";
import { CITYGML_ACCEPT, CITYGML_FILE, CityGmlPanel } from "./ImportCityGml.tsx";
import { FootprintPanel } from "./ImportFootprints.tsx";
import { VectorLayerPanel } from "./MapLayers.tsx";
import { TERRAIN_ACCEPT, TERRAIN_FILE, TerrainPanel } from "./Terrain.tsx";
import { VECTOR_ACCEPT, VECTOR_FILE } from "./vector-import.ts";

interface Proposal {
  readonly node: number;
  readonly name: string;
  readonly triangles: number;
  readonly hint?: string;
  readonly proposal:
    | {
        readonly class: string;
        readonly objectid: string;
        readonly lod: 2 | 3;
        readonly surfaces: Readonly<Record<"ground" | "wall" | "roof" | "outer-ceiling", number>>;
        readonly closed: boolean;
        readonly note?: string;
      }
    | { readonly problem: string };
}

interface Inspection {
  readonly crs: string;
  readonly checksum: string;
  readonly source: {
    readonly title: string;
    readonly kind: string;
    readonly capturedAt?: string;
    readonly accuracyMeters?: number;
    readonly blenderFile?: { readonly name: string };
  };
  readonly objects: readonly Proposal[];
}

/** One object's choice in the dialog. */
interface Choice {
  readonly include: boolean;
  readonly objectid: string;
  readonly lod: 2 | 3;
}

/**
 * "Import…": `pick` opens the file picker, `input` is its hidden field, and `panel` is the
 * mapping panel once files are picked (shown inline, guidelines rule 5): a CityGML file (.gml,
 * .xml), a package from Blender (.zip), building footprints (GeoJSON), a terrain model (ADR-0021) or a map layer's
 * vector data (ADR-0022: a Shapefile with its companions, a GeoPackage, or GeoJSON when asked).
 * `open` takes files dropped on the 3D view the same way.
 */
export function useImportPicker(
  onShow: (feature: NewFeature) => void,
  references: {
    readonly onPlacement: (lines: DefectLines) => void;
    readonly onAdded: (layer: TerrainLayer) => void;
    readonly onLayerAdded: () => void;
  },
): {
  readonly pick: () => void;
  readonly open: (files: readonly File[]) => void;
  readonly input: ReactNode;
  readonly panel: ReactNode;
} {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<readonly File[]>([]);
  const [asLayer, setAsLayer] = useState(false);
  const open = (next: readonly File[]) => {
    setFiles(next);
    setAsLayer(false);
  };
  const close = () => setFiles([]);
  const [file] = files;
  const key = file === undefined ? "" : `${file.name}-${file.lastModified}`;
  return {
    pick: () => input.current?.click(),
    open,
    input: (
      <input
        ref={input}
        type="file"
        multiple
        accept={`${CITYGML_ACCEPT},.zip,application/zip,.geojson,.json,application/geo+json,${TERRAIN_ACCEPT},${VECTOR_ACCEPT}`}
        hidden
        onChange={(e) => {
          open([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    ),
    panel:
      file === undefined ? undefined : files.some((f) => VECTOR_FILE.test(f.name)) || asLayer ? (
        <VectorLayerPanel
          key={key}
          files={files}
          onClose={close}
          onPlacement={references.onPlacement}
          onAdded={references.onLayerAdded}
          {...(asLayer ? { onAsFootprints: () => setAsLayer(false) } : {})}
        />
      ) : /\.zip$/i.test(file.name) ? (
        <PackagePanel key={key} file={file} onClose={close} onShow={onShow} />
      ) : CITYGML_FILE.test(file.name) ? (
        <CityGmlPanel key={key} file={file} onClose={close} onShow={onShow} />
      ) : TERRAIN_FILE.test(file.name) ? (
        <TerrainPanel
          key={key}
          file={file}
          onClose={close}
          onPlacement={references.onPlacement}
          onAdded={references.onAdded}
        />
      ) : (
        <FootprintPanel
          key={key}
          file={file}
          onClose={close}
          onShow={onShow}
          onAsLayer={() => setAsLayer(true)}
        />
      ),
  };
}

function PackagePanel(props: FileImportProps) {
  return (
    <FileImportPanel<Inspection>
      {...props}
      title="Import from Blender"
      path="/imports"
      field="package"
      inspecting="Inspecting the import package"
      importing="Importing the package"
    >
      {(inspection, draft) => <PackageForm inspection={inspection} draft={draft} />}
    </FileImportPanel>
  );
}

function PackageForm(props: { readonly inspection: Inspection; readonly draft: DraftSender }) {
  const { inspection } = props;
  const [choices, setChoices] = useState<ReadonlyMap<number, Choice>>(
    () =>
      new Map(
        inspection.objects.flatMap((o) =>
          "objectid" in o.proposal
            ? [[o.node, { include: true, objectid: o.proposal.objectid, lod: o.proposal.lod }]]
            : [],
        ),
      ),
  );
  const choose = (node: number, change: Partial<Choice>) =>
    setChoices((all) => {
      const next = new Map(all);
      const was = all.get(node);
      if (was !== undefined) next.set(node, { ...was, ...change });
      return next;
    });
  const chosen = [...choices.entries()].filter(([, c]) => c.include);

  return (
    <ImportForm
      draft={props.draft}
      intent={`Import ${inspection.source.title}`}
      action={`Import ${plural(chosen.length, "object")}`}
      ready={chosen.length > 0}
      mapping={() => chosen.map(([node, c]) => ({ node, objectid: c.objectid.trim(), lod: c.lod }))}
    >
      <h4 className="section-title">Source</h4>
      <p>
        {inspection.source.title}
        <span className="muted">
          {" "}
          · {inspection.source.kind}
          {inspection.source.capturedAt !== undefined &&
            ` · captured ${inspection.source.capturedAt}`}
          {inspection.source.accuracyMeters !== undefined &&
            ` · ±${inspection.source.accuracyMeters} m`}
          {inspection.source.blenderFile !== undefined &&
            ` · from ${inspection.source.blenderFile.name}`}
        </span>
      </p>

      <h4 className="section-title">What each object becomes</h4>
      <ul className="import-objects">
        {inspection.objects.map((o) => {
          const choice = choices.get(o.node);
          const p = o.proposal;
          return (
            <li key={o.node}>
              {"problem" in p || choice === undefined ? (
                <p>
                  <strong>{o.name}</strong>{" "}
                  <span className="muted">
                    cannot be imported: {"problem" in p ? p.problem : ""}
                  </span>
                </p>
              ) : (
                <>
                  <label className="import-include">
                    <input
                      type="checkbox"
                      checked={choice.include}
                      onChange={(e) => choose(o.node, { include: e.target.checked })}
                    />
                    <strong>{o.name}</strong> → a building
                  </label>
                  <p className="support">
                    {o.triangles.toLocaleString()} triangles · {describe(p.surfaces)} ·{" "}
                    {p.closed ? "Closed mesh with solid" : "Open mesh, surfaces only"}
                    {p.note !== undefined && ` · ${p.note}`}
                  </p>
                  {choice.include && (
                    <details className="inspector-more">
                      <summary>
                        {choice.objectid} · LoD {choice.lod}
                      </summary>
                      <div className="import-fields">
                        <label>
                          <span className="muted">Identifier</span>
                          <input
                            className="input"
                            value={choice.objectid}
                            required
                            onChange={(e) => choose(o.node, { objectid: e.target.value })}
                          />
                        </label>
                        <label>
                          <span className="muted">
                            <Term topic="lod">Level of detail</Term>
                          </span>
                          <select
                            className="input"
                            value={choice.lod}
                            onChange={(e) =>
                              choose(o.node, { lod: e.target.value === "3" ? 3 : 2 })
                            }
                          >
                            <option value={2}>LoD 2</option>
                            <option value={3}>LoD 3</option>
                          </select>
                        </label>
                      </div>
                    </details>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </ImportForm>
  );
}

/** Surface counts in words, e.g. "1,727 wall, 685 roof and 630 overhang underside triangles". */
function describe(surfaces: Readonly<Record<string, number>>): string {
  const names: Record<string, string> = {
    ground: "ground",
    wall: "wall",
    roof: "roof",
    "outer-ceiling": "overhang underside",
  };
  const parts = Object.entries(surfaces)
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => `${n.toLocaleString()} ${names[kind] ?? kind}`);
  const last = parts.pop();
  return parts.length === 0
    ? `${last ?? "no"} triangles`
    : `${parts.join(", ")} and ${last} triangles`;
}
