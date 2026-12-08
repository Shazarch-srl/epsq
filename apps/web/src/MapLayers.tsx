/**
 * Map layers (ADR-0022): add vector data from a file or imagery from a map service, list the
 * layers in the Model panel, show or hide each, set how it is drawn, retire one. Adding or
 * retiring changes no feature, so neither needs a change set.
 */
import type { Vec3, VectorResult } from "@epsq/geometry";
import { useEffect, useRef, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { send } from "./api.ts";
import type { DefectLines, MapLayer } from "./api-types.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { Sheet, SheetRow } from "./inspector-parts.tsx";
import { chooseSrid, epsgOf, type ImageryService, type TileMatrix } from "./map-imagery.ts";
import { type ReadVector, readVectorFiles } from "./vector-import.ts";

const NO_PLACEMENT: DefectLines = [];
const epsg = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined);

/** The database's CRS, as `POST /transform` names it. */
async function databaseSrid(): Promise<number | undefined> {
  const answer = await send<{ srid: number }>("POST", "/transform", { to: "database", points: [] });
  return answer.ok ? answer.data.srid : undefined;
}

/** Every coordinate pair of a feature's geometry. */
function* coordinates(geometry: unknown): Generator<readonly number[]> {
  const g = geometry as { type: string; coordinates?: unknown; geometries?: unknown[] };
  if (g.type === "GeometryCollection") {
    for (const member of g.geometries ?? []) yield* coordinates(member);
    return;
  }
  const walk = function* (c: unknown): Generator<readonly number[]> {
    if (Array.isArray(c) && typeof c[0] === "number") yield c as number[];
    else if (Array.isArray(c)) for (const inner of c) yield* walk(inner);
  };
  yield* walk(g.coordinates);
}

/** "Import…" with a vector file: what it holds, where it falls, and "Add layer". */
export function VectorLayerPanel(props: {
  readonly files: readonly File[];
  readonly onClose: () => void;
  readonly onPlacement: (lines: DefectLines) => void;
  readonly onAdded: () => void;
  /** For GeoJSON: read it as building footprints instead. */
  readonly onAsFootprints?: () => void;
}) {
  const { files, onPlacement } = props;
  const editing = useEditing();
  const heading = useRef<HTMLHeadingElement>(null);
  const [read, setRead] = useState<ReadVector & { result: VectorResult & { ok: true } }>();
  const [problem, setProblem] = useState<string>();
  const [name, setName] = useState("");
  const [srid, setSrid] = useState("");
  const [outline, setOutline] = useState<{ srid: number } | { problem: string }>();
  const [busy, setBusy] = useState(false);
  usePendingActivity("Reading the vector file", read === undefined && problem === undefined);
  usePendingActivity("Adding the map layer", busy);

  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    let current = true;
    readVectorFiles(files)
      .then((answer) => {
        if (!current) return;
        if (!answer.result.ok) {
          setProblem(answer.result.problem);
          return;
        }
        setRead({ ...answer, result: answer.result });
        setName(answer.file.name.replace(/\.[^.]+$/, ""));
        setSrid(answer.result.srid?.toString() ?? "");
      })
      .catch((error: unknown) => {
        if (current) setProblem(error instanceof Error ? error.message : String(error));
      });
    return () => {
      current = false;
    };
  }, [files]);

  // Where the data falls: its box in the CRS given, or else the database's.
  const chosenSrid = epsg(srid);
  useEffect(() => {
    if (read === undefined) return;
    let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
    let height = Infinity;
    for (const feature of read.result.features) {
      for (const [x = 0, y = 0, z] of coordinates(feature.geometry)) {
        [west, south, east, north] = [
          Math.min(west, x),
          Math.min(south, y),
          Math.max(east, x),
          Math.max(north, y),
        ];
        if (z !== undefined) height = Math.min(height, z);
      }
    }
    let current = true;
    void send<{ srid: number; corners: Vec3[] }>("POST", "/terrains/outline", {
      ...(chosenSrid === undefined ? {} : { srid: chosenSrid }),
      west,
      north,
      east,
      south,
      height: Number.isFinite(height) ? height : 0,
    }).then((answer) => {
      if (!current) return;
      if (!answer.ok) {
        setOutline({ problem: answer.message });
        onPlacement(NO_PLACEMENT);
        return;
      }
      setOutline({ srid: answer.data.srid });
      if (chosenSrid === undefined) setSrid(String(answer.data.srid));
      const [first] = answer.data.corners;
      onPlacement(first === undefined ? NO_PLACEMENT : [[...answer.data.corners, first]]);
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
    const answer = await send<MapLayer>("POST", "/map-layers", {
      kind: "vector",
      name,
      srid: chosenSrid,
      file: { name: read.file.name, sha256: read.sha256 },
      features: read.result.features,
    });
    setBusy(false);
    if (!answer.ok) {
      setProblem(answer.message);
      return;
    }
    props.onAdded();
    props.onClose();
  }

  const types = new Map<string, number>();
  for (const feature of read?.result.features ?? []) {
    types.set(feature.geometry.type, (types.get(feature.geometry.type) ?? 0) + 1);
  }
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
          Add a map layer
        </h3>
        <button type="button" className="button" onClick={props.onClose}>
          Cancel
        </button>
      </header>
      <p className="muted">{files.map((f) => f.name).join(", ")}</p>
      {props.onAsFootprints !== undefined && (
        <button type="button" className="link-button" onClick={props.onAsFootprints}>
          Import it as building footprints instead
        </button>
      )}
      {problem !== undefined && read === undefined && (
        <div className="import-problem" role="alert">
          <p>{problem}</p>
        </div>
      )}
      {read === undefined && problem === undefined && <p className="muted">Reading the file…</p>}
      {read !== undefined && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <p>
            A <Term topic="map-layer">map layer</Term> shows the file's outlines and points in the
            3D view, to draw from: drawing snaps to them. It is a reference: the model does not
            change.
          </p>
          <Sheet>
            <SheetRow
              term="Features"
              value={[...types].map(([type, n]) => `${n.toLocaleString()} ${type}`).join(", ")}
            />
            {read.result.withoutGeometry > 0 && (
              <SheetRow
                term="Left out"
                value={`${read.result.withoutGeometry.toLocaleString()} without a geometry`}
              />
            )}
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
          <p className="muted">
            {read.result.srid !== undefined
              ? "The CRS is the file's."
              : "The file does not say its CRS: the model's is assumed. Correct it if the outline in the 3D view is in the wrong place."}
          </p>
          {outline !== undefined && "problem" in outline && (
            <p className="import-problem" role="alert">
              {outline.problem}
            </p>
          )}
          {placed && <p className="muted">The outline in the 3D view shows where the data lies.</p>}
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
            The file is recorded as the layer's <Term topic="source">source</Term>, with its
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
              Add layer
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** A layer a service offers, as its capabilities describe it. */
interface Offered {
  readonly name: string;
  readonly title: string;
  /** What adding it stores, or why it cannot be added. */
  readonly service: ImageryService | string;
}

/** What a service's capabilities offer, read in the editor. */
interface Capabilities {
  readonly title: string;
  readonly license?: string;
  readonly layers: readonly Offered[];
  /** The WMS's image formats the editor can lay: PNG and JPEG, as offered. */
  readonly formats?: readonly string[];
}

const ns = {
  ows: "http://www.opengis.net/ows/1.1",
  xlink: "http://www.w3.org/1999/xlink",
};

/** Child elements named `name` (any namespace) of `parent`. */
const children = (parent: Element, name: string) =>
  [...parent.children].filter((c) => c.localName === name);
const child = (parent: Element, name: string) => children(parent, name)[0];
const textOf = (parent: Element | undefined, name: string) =>
  parent === undefined ? undefined : child(parent, name)?.textContent?.trim() || undefined;

/** A WMS's capabilities (OGC 06-042 §7.2): its named layers in a CRS the model can use. */
function wmsCapabilities(root: Element, url: string, srid: number): Capabilities {
  const version = root.getAttribute("version") === "1.1.1" ? "1.1.1" : "1.3.0";
  const service = child(root, "Service");
  const capability = child(root, "Capability");
  const getMap = capability === undefined ? undefined : child(capability, "Request");
  const map = getMap === undefined ? undefined : child(getMap, "GetMap");
  const offered = map === undefined ? [] : children(map, "Format").map((f) => f.textContent ?? "");
  const formats = ["image/png", "image/jpeg"].filter((f) => offered.includes(f));
  const format = formats[0] ?? offered[0] ?? "image/png";
  const href =
    map?.querySelector("Get OnlineResource")?.getAttributeNS(ns.xlink, "href") ??
    url.replace(/\?.*$/, "");
  const layers: Offered[] = [];
  const visit = (layer: Element, inherited: number[]) => {
    const crs = [
      ...inherited,
      ...children(layer, version === "1.3.0" ? "CRS" : "SRS").flatMap((c) =>
        (c.textContent ?? "").split(/\s+/).flatMap((n) => epsgOf(n) ?? []),
      ),
    ];
    const name = textOf(layer, "Name");
    if (name !== undefined) {
      const chosen = chooseSrid(crs, srid);
      layers.push({
        name,
        title: textOf(layer, "Title") ?? name,
        service:
          chosen === undefined
            ? `It is offered in no CRS the model can use (EPSG:${srid}, 3857 or 4326).`
            : {
                protocol: "wms",
                url: href,
                version,
                layers: name,
                styles: "",
                format,
                srid: chosen,
              },
      });
    }
    for (const inner of children(layer, "Layer")) visit(inner, crs);
  };
  const top = capability === undefined ? undefined : child(capability, "Layer");
  if (top !== undefined) visit(top, []);
  const license = [textOf(service, "AccessConstraints"), textOf(service, "Fees")]
    .filter((t) => t !== undefined && !/^none$/i.test(t))
    .join("; ");
  return {
    title: textOf(service, "Title") ?? url,
    ...(license === "" ? {} : { license }),
    layers,
    formats,
  };
}

/** A WMTS's capabilities (OGC 07-057r7 §7.1): its layers' tiles in a metric matrix set. */
function wmtsCapabilities(root: Element, url: string, srid: number): Capabilities {
  const contents = child(root, "Contents");
  const sets = new Map<string, { srid: number | undefined; matrices: TileMatrix[] }>();
  for (const set of contents === undefined ? [] : children(contents, "TileMatrixSet")) {
    const id = textOf(set, "Identifier");
    if (id === undefined) continue;
    const setSrid = epsgOf(textOf(set, "SupportedCRS") ?? "");
    const matrices = children(set, "TileMatrix").map((m): TileMatrix => {
      const [x = 0, y = 0] = (textOf(m, "TopLeftCorner") ?? "").split(/\s+/).map(Number);
      return {
        id: textOf(m, "Identifier") ?? "",
        scaleDenominator: Number(textOf(m, "ScaleDenominator")),
        topLeft: [x, y],
        tileWidth: Number(textOf(m, "TileWidth")),
        tileHeight: Number(textOf(m, "TileHeight")),
        matrixWidth: Number(textOf(m, "MatrixWidth")),
        matrixHeight: Number(textOf(m, "MatrixHeight")),
      };
    });
    sets.set(id, { srid: setSrid, matrices });
  }
  const layers = (contents === undefined ? [] : children(contents, "Layer")).flatMap(
    (layer): Offered[] => {
      const name = textOf(layer, "Identifier");
      if (name === undefined) return [];
      const title = textOf(layer, "Title") ?? name;
      const style =
        children(layer, "Style").find((s) => s.getAttribute("isDefault") === "true") ??
        children(layer, "Style")[0];
      const linked = children(layer, "TileMatrixSetLink").flatMap(
        (l) => textOf(l, "TileMatrixSet") ?? [],
      );
      // Metric matrix sets only: their scale gives metres per pixel. The model's CRS first.
      const usable = linked
        .map((id) => ({ id, set: sets.get(id) }))
        .filter((s) => s.set?.srid !== undefined && ![4326, 4258, 4979].includes(s.set.srid));
      const chosen =
        usable.find((s) => s.set?.srid === srid) ??
        usable.find((s) => s.set?.srid === 3857) ??
        usable[0];
      const resource = children(layer, "ResourceURL").find(
        (r) => r.getAttribute("resourceType") === "tile",
      );
      const format = resource?.getAttribute("format") ?? textOf(layer, "Format") ?? "image/png";
      if (chosen?.set?.srid === undefined) {
        return [{ name, title, service: "It has tiles in no projected CRS the editor can lay." }];
      }
      const base = url.replace(/\?.*$/, "");
      const template = (
        resource?.getAttribute("template") ??
        `${base}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${encodeURIComponent(name)}&STYLE={Style}&FORMAT=${encodeURIComponent(format)}&TILEMATRIXSET={TileMatrixSet}&TILEMATRIX={TileMatrix}&TILEROW={TileRow}&TILECOL={TileCol}`
      )
        .replaceAll("{Style}", encodeURIComponent(textOf(style, "Identifier") ?? "default"))
        .replaceAll("{style}", encodeURIComponent(textOf(style, "Identifier") ?? "default"))
        .replaceAll("{TileMatrixSet}", encodeURIComponent(chosen.id));
      const service: ImageryService = {
        protocol: "wmts",
        url: base,
        template,
        srid: chosen.set.srid,
        matrices: chosen.set.matrices,
      };
      return [{ name, title, service }];
    },
  );
  const identification = child(root, "ServiceIdentification");
  const license = [textOf(identification, "AccessConstraints"), textOf(identification, "Fees")]
    .filter((t) => t !== undefined && !/^none$/i.test(t))
    .join("; ");
  return {
    title: textOf(identification, "Title") ?? url,
    ...(license === "" ? {} : { license }),
    layers,
  };
}

/** Read a service's capabilities from the browser: WMS, or WMTS when the address says so. */
async function readService(url: string, signal: AbortSignal): Promise<Capabilities | string> {
  const srid = (await databaseSrid()) ?? 3857;
  const order = /wmts/i.test(url) ? ["WMTS", "WMS"] : ["WMS", "WMTS"];
  for (const kind of order) {
    const asked = /[?&]request=/i.test(url)
      ? url
      : `${url}${url.includes("?") ? "&" : "?"}SERVICE=${kind}&REQUEST=GetCapabilities`;
    let text: string;
    try {
      const response = await fetch(asked, { signal });
      if (!response.ok) continue;
      text = await response.text();
    } catch {
      if (signal.aborted) return "Cancelled.";
      continue;
    }
    const root = new DOMParser().parseFromString(text, "application/xml").documentElement;
    if (root.localName === "WMS_Capabilities" || root.localName === "WMT_MS_Capabilities") {
      return wmsCapabilities(root, url, srid);
    }
    if (root.localName === "Capabilities" && root.namespaceURI?.includes("wmts")) {
      return wmtsCapabilities(root, url, srid);
    }
  }
  return "No WMS or WMTS answered at this address, or the service does not let the editor read it from this page (CORS).";
}

/** "Add a map service…": a WMS, WMTS or XYZ address, a layer of it, and "Add layer". */
export function ServicePanel(props: {
  readonly onClose: () => void;
  readonly onAdded: () => void;
}) {
  const editing = useEditing();
  const heading = useRef<HTMLHeadingElement>(null);
  const [url, setUrl] = useState("");
  const [reading, setReading] = useState<AbortController>();
  const [capabilities, setCapabilities] = useState<Capabilities>();
  const [chosen, setChosen] = useState(0);
  const [name, setName] = useState("");
  const [format, setFormat] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  usePendingActivity("Reading the map service", reading !== undefined);
  usePendingActivity("Adding the map layer", busy);
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => () => reading?.abort(), [reading]);

  const xyz = /\{z\}/.test(url) && /\{x\}/.test(url) && /\{y\}/.test(url);
  const layer = capabilities?.layers[chosen];

  async function read() {
    setProblem(undefined);
    setCapabilities(undefined);
    const controller = new AbortController();
    setReading(controller);
    const answer = await readService(url.trim(), controller.signal);
    setReading(undefined);
    if (typeof answer === "string") {
      setProblem(answer);
      return;
    }
    setCapabilities(answer);
    setFormat(answer.formats?.[0]);
    setChosen(0);
    setName(answer.layers[0]?.title ?? answer.title);
  }

  async function add() {
    const offered: ImageryService | string | undefined = xyz
      ? { protocol: "xyz", url: url.trim(), srid: 3857 }
      : layer?.service;
    if (offered === undefined || typeof offered === "string") return;
    const service =
      offered.protocol === "wms" && format !== undefined ? { ...offered, format } : offered;
    setBusy(true);
    setProblem(undefined);
    const answer = await send<MapLayer>("POST", "/map-layers", {
      kind: service.protocol,
      name,
      title: xyz ? url.trim() : `${capabilities?.title ?? ""} · ${layer?.title ?? ""}`,
      service,
      ...(capabilities?.license === undefined ? {} : { license: capabilities.license }),
    });
    setBusy(false);
    if (!answer.ok) {
      setProblem(answer.message);
      return;
    }
    props.onAdded();
    props.onClose();
  }

  return (
    <section
      className="import-panel"
      aria-labelledby="service-title"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        props.onClose();
      }}
    >
      <header className="import-header">
        <h3 id="service-title" ref={heading} tabIndex={-1}>
          Add a map service
        </h3>
        <button type="button" className="button" onClick={props.onClose}>
          Cancel
        </button>
      </header>
      <p>
        Imagery from a WMS or WMTS, such as a mapping agency's orthophotos, or XYZ tiles, laid on
        the terrain or at a height. The service is linked, not copied: it must allow this page to
        read it.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (xyz || capabilities !== undefined) void add();
          else void read();
        }}
      >
        <label className="import-intent">
          <span className="muted">Address (WMS, WMTS, or XYZ with {"{z}/{x}/{y}"})</span>
          <input
            className="input"
            type="url"
            value={url}
            required
            placeholder="https://…"
            onChange={(e) => {
              setUrl(e.target.value);
              setCapabilities(undefined);
            }}
          />
        </label>
        {!xyz && capabilities === undefined && (
          <div className="import-actions">
            <button
              type="submit"
              className="button"
              disabled={reading !== undefined || url.trim() === ""}
            >
              Read the service
            </button>
          </div>
        )}
        {capabilities !== undefined && (
          <>
            <Sheet>
              <SheetRow term="Service" value={capabilities.title} />
              {capabilities.license !== undefined && (
                <SheetRow term="Licence" value={capabilities.license} />
              )}
            </Sheet>
            <label className="import-intent">
              <span className="muted">Layer</span>
              <select
                className="input"
                value={chosen}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setChosen(next);
                  setName(capabilities.layers[next]?.title ?? name);
                }}
              >
                {capabilities.layers.map((l, i) => (
                  <option key={l.name} value={i}>
                    {l.title}
                  </option>
                ))}
              </select>
            </label>
            {typeof layer?.service === "string" ? (
              <p className="import-problem" role="alert">
                {layer.service}
              </p>
            ) : (
              layer?.service !== undefined && (
                <p className="muted">
                  {layer.service.protocol === "wms" ? "WMS images" : "WMTS tiles"} in EPSG:
                  {layer.service.srid}.
                </p>
              )
            )}
            {layer?.service !== undefined &&
              typeof layer.service !== "string" &&
              layer.service.protocol === "wms" &&
              (capabilities.formats?.length ?? 0) > 1 && (
                <label className="import-intent">
                  <span className="muted">Images as</span>
                  <select
                    className="input"
                    value={format}
                    onChange={(e) => setFormat(e.target.value)}
                  >
                    <option value="image/png">PNG, keeps transparency</option>
                    <option value="image/jpeg">JPEG, loads faster</option>
                  </select>
                </label>
              )}
          </>
        )}
        {(xyz || capabilities !== undefined) && (
          <>
            {xyz && <p className="muted">XYZ tiles in Web Mercator (EPSG:3857).</p>}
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
              The service's address is recorded as the layer's <Term topic="source">source</Term>.
            </p>
            <div className="import-actions">
              <button
                type="submit"
                className="button primary"
                disabled={
                  busy ||
                  editing.readOnly !== undefined ||
                  (!xyz && (layer === undefined || typeof layer.service === "string"))
                }
                title={editing.readOnly}
              >
                Add layer
              </button>
            </div>
          </>
        )}
        {problem !== undefined && (
          <p className="import-problem" role="alert">
            {problem}
          </p>
        )}
      </form>
    </section>
  );
}

const KIND: Record<MapLayer["kind"], { icon: IconName; label: string }> = {
  wms: { icon: "map-service", label: "WMS images" },
  wmts: { icon: "map-service", label: "WMTS tiles" },
  xyz: { icon: "map-service", label: "XYZ tiles" },
  vector: { icon: "vector-layer", label: "Vector file" },
};

/** The Model panel's map layers, top first: each shown or hidden, its settings nested. */
export function MapLayerList(props: {
  readonly layers: readonly MapLayer[];
  readonly hidden: ReadonlySet<string>;
  readonly onHidden: (hidden: ReadonlySet<string>) => void;
  readonly onChanged: () => void;
}) {
  const editing = useEditing();
  const [working, setWorking] = useState<string>();
  const [problem, setProblem] = useState<string>();
  usePendingActivity("Changing the map layer", working !== undefined);
  if (props.layers.length === 0) {
    return (
      <p className="muted section-empty">
        No map layers yet. Add a map service, or drop a GeoJSON, GeoPackage or Shapefile on the 3D
        view.
      </p>
    );
  }
  const readOnly = editing.readOnly !== undefined;

  async function change(layer: MapLayer, write: () => Promise<{ ok: boolean; message?: string }>) {
    setWorking(layer.id);
    setProblem(undefined);
    const answer = await write();
    setWorking(undefined);
    if (answer.ok) props.onChanged();
    else setProblem(answer.message);
  }
  const display = (
    layer: MapLayer,
    settings: Partial<Pick<MapLayer, "draped" | "height" | "opacity" | "position">>,
  ) => change(layer, () => send("PATCH", `/map-layers/${layer.id}`, settings));
  // Listed top first; positions are bottom first.
  const top = [...props.layers].reverse();
  const swap = (a: MapLayer, b: MapLayer) =>
    change(a, async () => {
      const first = await send("PATCH", `/map-layers/${a.id}`, { position: b.position });
      return first.ok ? send("PATCH", `/map-layers/${b.id}`, { position: a.position }) : first;
    });

  return (
    <>
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
      <ul className="terrain-layers">
        {top.map((layer, i) => {
          const hidden = props.hidden.has(layer.id);
          const kind = KIND[layer.kind];
          const above = top[i - 1];
          const below = top[i + 1];
          return (
            <li key={layer.id}>
              <div className={hidden ? "tree-class layer-off" : "tree-class"}>
                <details className="terrain-layer">
                  <summary className="tree-row">
                    <Icon name={kind.icon} size={16} />
                    <span className="tree-label">{layer.name}</span>
                  </summary>
                  <Sheet nested>
                    <SheetRow term="Kind" value={kind.label} />
                    <SheetRow
                      term="Source"
                      value={
                        layer.source.uri === undefined ? (
                          layer.source.title
                        ) : (
                          <a href={layer.source.uri} target="_blank" rel="noreferrer">
                            {layer.source.title}
                          </a>
                        )
                      }
                    />
                    {layer.source.license !== undefined && (
                      <SheetRow term="Licence" value={layer.source.license} />
                    )}
                    <SheetRow
                      term="CRS"
                      value={`EPSG:${layer.srid ?? layer.service?.srid ?? "?"}`}
                    />
                    {layer.featureCount !== undefined && (
                      <SheetRow term="Features" value={layer.featureCount.toLocaleString()} />
                    )}
                    <SheetRow
                      term="Added"
                      value={`${layer.addedBy}, ${new Date(layer.addedAt).toLocaleString()}`}
                    />
                  </Sheet>
                  <fieldset className="layer-display" disabled={readOnly || working !== undefined}>
                    <legend className="muted">How it is drawn</legend>
                    {layer.kind !== "vector" && (
                      <label className="import-intent">
                        <span className="muted">Opacity</span>
                        <input
                          type="range"
                          min={0.1}
                          max={1}
                          step={0.1}
                          defaultValue={layer.opacity}
                          aria-valuetext={`${Math.round(layer.opacity * 100)}%`}
                          onPointerUp={(e) =>
                            void display(layer, { opacity: Number(e.currentTarget.value) })
                          }
                          onKeyUp={(e) =>
                            void display(layer, { opacity: Number(e.currentTarget.value) })
                          }
                        />
                      </label>
                    )}
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={layer.draped}
                        onChange={(e) => void display(layer, { draped: e.target.checked })}
                      />
                      On the terrain, where one is shown under it
                    </label>
                    <label className="import-intent">
                      <span className="muted">
                        {layer.draped ? "Height elsewhere (m)" : "Height (m)"}
                      </span>
                      <input
                        className="input"
                        type="number"
                        step="any"
                        defaultValue={layer.height}
                        onBlur={(e) => {
                          const height = Number(e.target.value);
                          if (e.target.value !== "" && height !== layer.height) {
                            void display(layer, { height });
                          }
                        }}
                      />
                    </label>
                  </fieldset>
                  <div className="import-actions">
                    <button
                      type="button"
                      className="button"
                      disabled={readOnly || working !== undefined}
                      title="Removes the layer from the view; the ledger keeps who added and retired it."
                      onClick={() =>
                        void change(layer, () => send("POST", `/map-layers/${layer.id}/retire`))
                      }
                    >
                      Retire
                    </button>
                  </div>
                </details>
                <button
                  type="button"
                  className="layer-button"
                  aria-label={`Move ${layer.name} up`}
                  title={`Draw ${layer.name} over the layer above it`}
                  disabled={above === undefined || readOnly || working !== undefined}
                  onClick={() => above !== undefined && void swap(layer, above)}
                >
                  <Icon name="move-up" />
                </button>
                <button
                  type="button"
                  className="layer-button"
                  aria-label={`Move ${layer.name} down`}
                  title={`Draw ${layer.name} under the layer below it`}
                  disabled={below === undefined || readOnly || working !== undefined}
                  onClick={() => below !== undefined && void swap(layer, below)}
                >
                  <Icon name="move-down" />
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
                  onClick={() => {
                    const next = new Set(props.hidden);
                    if (!next.delete(layer.id)) next.add(layer.id);
                    props.onHidden(next);
                  }}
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
