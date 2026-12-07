/**
 * Terrain reference layers (ADR-0021): read a DTM file here, see what it holds and where it
 * falls, add it; list the layers in the Model panel, show or hide each, retire one. Adding or
 * retiring changes no feature, so neither needs a change set.
 */
import {
  type GridResult,
  gridHeights,
  readAsciiGrid,
  readGeoTiff,
  readXyz,
  type TerrainGrid,
  type Vec3,
} from "@epsq/geometry";
import { useEffect, useRef, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import type { DefectLines, TerrainLayer } from "./api-types.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { postForm } from "./ImportPackage.tsx";
import { Icon } from "./icons.tsx";
import { Sheet, SheetRow } from "./inspector-parts.tsx";

/** File names the terrain readers take: GeoTIFF, ESRI ASCII Grid and XYZ text. */
export const TERRAIN_FILE = /\.(tiff?|asc|xyz|txt)$/i;
export const TERRAIN_ACCEPT = ".tif,.tiff,.asc,.xyz,.txt";

const NO_PLACEMENT: DefectLines = [];

/** The grid a file holds, by its extension, and the file's SHA-256 for its source. */
async function readTerrain(file: File): Promise<{ result: GridResult; sha256: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha256 = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (/\.tiff?$/i.test(file.name)) return { result: await readGeoTiff(bytes), sha256 };
  const text = new TextDecoder().decode(bytes);
  return { result: /\.asc$/i.test(file.name) ? readAsciiGrid(text) : readXyz(text), sha256 };
}

/** The heights as the server takes them: 32-bit floats, little-endian. */
function heightBytes(grid: TerrainGrid): Blob {
  const view = new DataView(new ArrayBuffer(grid.heights.length * 4));
  for (let i = 0; i < grid.heights.length; i++) {
    view.setFloat32(i * 4, grid.heights[i] as number, true);
  }
  return new Blob([view.buffer]);
}

const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 });
const epsg = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined);

/** "Import…" with a DTM file: what the file holds, where it falls, and "Add terrain". */
export function TerrainPanel(props: {
  readonly file: File;
  readonly onClose: () => void;
  /** Where the grid would go, Earth-centred, for the 3D view; empty to clear. */
  readonly onPlacement: (lines: DefectLines) => void;
  readonly onAdded: (layer: TerrainLayer) => void;
}) {
  const { file, onPlacement } = props;
  const editing = useEditing();
  const heading = useRef<HTMLHeadingElement>(null);
  const [read, setRead] = useState<{
    grid: TerrainGrid;
    sha256: string;
    heights: ReturnType<typeof gridHeights>;
  }>();
  const [problem, setProblem] = useState<string>();
  const [name, setName] = useState(file.name.replace(/\.[^.]+$/, ""));
  const [srid, setSrid] = useState("");
  const [vertical, setVertical] = useState("");
  const [outline, setOutline] = useState<{ srid: number } | { problem: string }>();
  const [busy, setBusy] = useState(false);
  usePendingActivity("Reading the terrain file", read === undefined && problem === undefined);
  usePendingActivity("Adding the terrain", busy);

  useEffect(() => heading.current?.focus(), []);

  useEffect(() => {
    let current = true;
    readTerrain(file)
      .then(({ result, sha256 }) => {
        if (!current) return;
        if (!result.ok) {
          setProblem(result.problem);
          return;
        }
        setRead({ grid: result.grid, sha256, heights: gridHeights(result.grid) });
        setSrid(result.grid.srid?.toString() ?? "");
        setVertical(result.grid.verticalSrid?.toString() ?? "");
      })
      .catch((error: unknown) => {
        if (current) setProblem(error instanceof Error ? error.message : String(error));
      });
    return () => {
      current = false;
    };
  }, [file]);

  // Where the grid falls, in the CRS given or else the database's, which the answer names.
  const chosenSrid = epsg(srid);
  useEffect(() => {
    if (read === undefined) return;
    const { grid, heights } = read;
    let current = true;
    void fetch("/api/terrains/outline", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(chosenSrid === undefined ? {} : { srid: chosenSrid }),
        west: grid.west,
        north: grid.north,
        east: grid.west + grid.columns * grid.cellWidth,
        south: grid.north - grid.rows * grid.cellHeight,
        height: heights.min,
      }),
    })
      .then(async (response) => {
        const answer = (await response.json()) as
          | { srid: number; corners: Vec3[] }
          | { error: string };
        if (!current) return;
        if ("error" in answer) {
          setOutline({ problem: answer.error });
          onPlacement(NO_PLACEMENT);
          return;
        }
        setOutline({ srid: answer.srid });
        if (chosenSrid === undefined) setSrid(String(answer.srid));
        const [first] = answer.corners;
        onPlacement(first === undefined ? NO_PLACEMENT : [[...answer.corners, first]]);
      })
      .catch(() => {
        if (current) setOutline({ problem: "The EPSq server is not answering." });
      });
    return () => {
      current = false;
    };
  }, [read, chosenSrid, onPlacement]);
  useEffect(() => () => onPlacement(NO_PLACEMENT), [onPlacement]);

  async function add() {
    if (read === undefined || chosenSrid === undefined) return;
    setBusy(true);
    setProblem(undefined);
    const { grid } = read;
    const body = new FormData();
    body.set("heights", heightBytes(grid), "heights.f32");
    body.set(
      "layer",
      JSON.stringify({
        name,
        srid: chosenSrid,
        verticalSrid: epsg(vertical) ?? null,
        west: grid.west,
        north: grid.north,
        cellWidth: grid.cellWidth,
        cellHeight: grid.cellHeight,
        columns: grid.columns,
        rows: grid.rows,
        file: { name: file.name, sha256: read.sha256 },
      }),
    );
    const answer = await postForm<TerrainLayer>("/terrains", body);
    setBusy(false);
    if (!answer.ok) {
      setProblem(answer.message);
      return;
    }
    props.onAdded(answer.data);
    props.onClose();
  }

  const grid = read?.grid;
  const heights = read?.heights;
  const missing =
    grid === undefined || heights === undefined ? 0 : grid.heights.length - heights.known;
  const placed = outline !== undefined && "srid" in outline && outline.srid === chosenSrid;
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
          Add terrain
        </h3>
        <button type="button" className="button" onClick={props.onClose}>
          Cancel
        </button>
      </header>
      <p className="muted">{file.name}</p>

      {problem !== undefined && read === undefined && (
        <div className="import-problem" role="alert">
          <p>{problem}</p>
        </div>
      )}
      {read === undefined && problem === undefined && <p className="muted">Reading the file…</p>}

      {grid !== undefined && heights !== undefined && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <p>
            A <Term topic="terrain">terrain layer</Term> shows the ground under the model in the 3D
            view. It is a reference: the model does not change.
          </p>
          <Sheet>
            <SheetRow
              term="Grid"
              value={`${grid.columns.toLocaleString()} × ${grid.rows.toLocaleString()} cells of ${number(grid.cellWidth)} × ${number(grid.cellHeight)}`}
            />
            <SheetRow term="Heights" value={`${number(heights.min)} to ${number(heights.max)} m`} />
            {missing > 0 && (
              <SheetRow term="No height" value={`${missing.toLocaleString()} cells`} />
            )}
            <SheetRow
              term="North-west corner"
              value={`${number(grid.west)}, ${number(grid.north)}`}
            />
          </Sheet>

          <label className="import-intent">
            <span className="muted">
              <Term topic="crs">CRS</Term> (EPSG code)
            </span>
            <input
              className="input"
              inputMode="numeric"
              value={srid}
              required
              pattern="\d+"
              onChange={(e) => setSrid(e.target.value)}
            />
          </label>
          <label className="import-intent">
            <span className="muted">Vertical datum (EPSG code)</span>
            <input
              className="input"
              inputMode="numeric"
              value={vertical}
              pattern="\d*"
              placeholder="Unknown"
              onChange={(e) => setVertical(e.target.value)}
            />
          </label>
          <p className="muted">
            {grid.srid !== undefined
              ? "The CRS is the file's."
              : "The file does not say its CRS: the model's is assumed. Correct it if the outline in the 3D view is in the wrong place."}{" "}
            {vertical === ""
              ? "Without a vertical datum, heights read from this terrain are marked as of unknown datum."
              : grid.verticalSrid !== undefined && "The vertical datum is the file's."}
          </p>
          {outline !== undefined && "problem" in outline && (
            <p className="import-problem" role="alert">
              {outline.problem}
            </p>
          )}
          {placed && (
            <p className="muted">The outline in the 3D view shows where the terrain will go.</p>
          )}

          <label className="import-intent">
            <span className="muted">Name</span>
            <input
              className="input"
              value={name}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <p className="muted">
            The file is recorded as the terrain's <Term topic="source">source</Term>, with its
            checksum.
          </p>
          {problem !== undefined && (
            <p className="import-problem" role="alert">
              {problem}
            </p>
          )}
          <div className="import-actions">
            <button
              type="submit"
              className="button primary"
              disabled={busy || !placed || editing.readOnly !== undefined}
              title={editing.readOnly}
            >
              Add terrain
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** The Model panel's terrain layers: each one shown or hidden, its details and retiring nested. */
export function TerrainLayers(props: {
  readonly layers: readonly TerrainLayer[];
  readonly hidden: ReadonlySet<string>;
  readonly onHidden: (hidden: ReadonlySet<string>) => void;
  /** Layers drawn see-through, to show what lies under the ground. */
  readonly seeThrough: ReadonlySet<string>;
  readonly onSeeThrough: (seeThrough: ReadonlySet<string>) => void;
  readonly onRetired: () => void;
}) {
  const editing = useEditing();
  const [retiring, setRetiring] = useState<string>();
  const [problem, setProblem] = useState<string>();
  usePendingActivity("Retiring the terrain", retiring !== undefined);
  if (props.layers.length === 0) {
    return (
      <p className="muted section-empty">
        No terrain yet. Drop a GeoTIFF, ASCII Grid or XYZ file on the 3D view, or use Import….
      </p>
    );
  }

  async function retire(layer: TerrainLayer) {
    setRetiring(layer.id);
    setProblem(undefined);
    const answer = await postForm(`/terrains/${layer.id}/retire`, new FormData());
    setRetiring(undefined);
    if (answer.ok) props.onRetired();
    else setProblem(answer.message);
  }

  return (
    <>
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
      <ul className="terrain-layers">
        {props.layers.map((layer) => {
          const hidden = props.hidden.has(layer.id);
          const seeThrough = props.seeThrough.has(layer.id);
          return (
            <li key={layer.id}>
              <div className={hidden ? "tree-class layer-off" : "tree-class"}>
                <details className="terrain-layer">
                  <summary className="tree-row">
                    <Icon name="relief" size={16} />
                    <span className="tree-label">{layer.name}</span>
                  </summary>
                  <Sheet nested>
                    <SheetRow term="Source" value={layer.source.title} />
                    <SheetRow term="CRS" value={`EPSG:${layer.srid}`} />
                    <SheetRow
                      term="Vertical datum"
                      value={
                        layer.verticalSrid === undefined ? (
                          <span className="code-outside">Unknown</span>
                        ) : (
                          `EPSG:${layer.verticalSrid}`
                        )
                      }
                    />
                    <SheetRow
                      term="Grid"
                      value={`${layer.columns.toLocaleString()} × ${layer.rows.toLocaleString()} cells of ${number(layer.cellWidth)} × ${number(layer.cellHeight)}`}
                    />
                    <SheetRow
                      term="Heights"
                      value={`${number(layer.minHeight)} to ${number(layer.maxHeight)} m`}
                    />
                    <SheetRow
                      term="Added"
                      value={`${layer.addedBy}, ${new Date(layer.addedAt).toLocaleString()}`}
                    />
                  </Sheet>
                  <div className="import-actions">
                    <button
                      type="button"
                      className="button"
                      disabled={retiring !== undefined || editing.readOnly !== undefined}
                      title="Removes the terrain from the view; the ledger keeps who added and retired it."
                      onClick={() => void retire(layer)}
                    >
                      Retire
                    </button>
                  </div>
                </details>
                <button
                  type="button"
                  className="layer-button see-through"
                  aria-pressed={seeThrough}
                  aria-label={`See through ${layer.name}`}
                  title={
                    seeThrough
                      ? `Draw ${layer.name} opaque`
                      : `See through ${layer.name}, to what lies under the ground`
                  }
                  disabled={hidden}
                  onClick={() => props.onSeeThrough(toggled(props.seeThrough, layer.id))}
                >
                  <Icon name="see-through" />
                </button>
                <button
                  type="button"
                  className="layer-button"
                  aria-pressed={!hidden}
                  aria-label={`Show ${layer.name} in the 3D view`}
                  title={
                    hidden
                      ? `Show ${layer.name} in the 3D view`
                      : `Hide ${layer.name} in the 3D view`
                  }
                  onClick={() => props.onHidden(toggled(props.hidden, layer.id))}
                >
                  <Icon name={hidden ? "hidden" : "eye"} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** The set with `id` added, or taken out when it was in. */
function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}
