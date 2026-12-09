/**
 * Facade images (ADR-0022): a photo or a rectified image of a surface laid on it in the 3D
 * view, to model its details from. The person clicks the same point in the image and on the
 * surface, two or more times; the image is a reference and the model does not change.
 */
import {
  fitImageMap,
  imageOnPlane,
  type MatchedPoint,
  offPlane,
  onPlane,
  type PlaneFrame,
  planeFrameOf,
  residuals,
  surfaceMeshBatch,
  type Vec2,
  type Vec3,
} from "@epsq/geometry";
import { useEffect, useRef, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { getBytes, type Sent, send, sendForm, useResource } from "./api.ts";
import type { FacadeImage } from "./api-types.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { Icon } from "./icons.tsx";
import { IconButton, Section } from "./inspector-parts.tsx";
import { groundFrame } from "./map-imagery.ts";
import { useReferenceView } from "./reference-view.tsx";
import { TextureLaying } from "./TextureLaying.tsx";
import { sha256Of } from "./vector-import.ts";
import { textureCanvas } from "./viewport/texture-view.ts";
import type { Drape, ImageryLayer } from "./viewport/viewport.ts";

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
/** The tallest an image shows in the panel (CSS px). */
const PANEL_HEIGHT = 360;

/** Images laid on one surface, when it is planar; nothing otherwise. */
export function FacadeImages(props: {
  readonly objectid: string;
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
}) {
  const { objectid } = props;
  const editing = useEditing();
  const { surfaceOf, surfacesDrawn, facades, showFacade } = useReferenceView();
  // The surface's plane, once the view draws it; kept while the view draws other areas.
  const [frame, setFrame] = useState<PlaneFrame>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `surfacesDrawn` says the view drew anew.
  useEffect(() => {
    const found = frameOf(surfaceOf(objectid));
    if (found !== undefined) setFrame((current) => current ?? found);
  }, [objectid, surfaceOf, surfacesDrawn]);
  const [version, setVersion] = useState(0);
  const images = useResource<FacadeImage[]>(
    frame === undefined ? null : `/facade-images?surface=${encodeURIComponent(objectid)}`,
    "Loading the facade images",
    version,
  );
  const [laying, setLaying] = useState<{ file: File } | { image: FacadeImage }>();
  /** The image being laid as a texture of the model (ADR-0025). */
  const [texturing, setTexturing] = useState<FacadeImage>();
  const [problem, setProblem] = useState<string>();
  const [working, setWorking] = useState(false);
  usePendingActivity("Laying the facade image", working);
  const input = useRef<HTMLInputElement>(null);
  /** Images the person hid: they stay hidden until shown again. */
  const hidden = useRef(new Set<string>());
  const list = images?.status === "ok" ? images.data : [];

  // Show the surface's images that are not shown yet, unless the person hid them.
  useEffect(() => {
    if (frame === undefined) return;
    let current = true;
    for (const image of list) {
      if (facades.has(image.id) || hidden.current.has(image.id)) continue;
      if (laying !== undefined && "image" in laying && laying.image.id === image.id) continue;
      void layStored(image, frame).then(
        (layer) => current && layer !== undefined && showFacade(image.id, layer),
        (error: unknown) => current && setProblem(messageOf(error)),
      );
    }
    return () => {
      current = false;
    };
  }, [list, frame, facades, showFacade, laying]);

  if (frame === undefined) return null;
  const readOnly = editing.readOnly;

  async function retire(image: FacadeImage) {
    setWorking(true);
    setProblem(undefined);
    const answer = await send("POST", `/facade-images/${image.id}/retire`);
    setWorking(false);
    if (!answer.ok) {
      setProblem(answer.message);
      return;
    }
    showFacade(image.id, undefined);
    setVersion((n) => n + 1);
  }

  return (
    <Section
      id="facade-images"
      icon="facade-image"
      title="Images laid on it"
      count={list.length > 0 ? list.length : undefined}
      explain={
        <>
          Photos or rectified images of this surface, laid on it in the 3D view to model its details
          from. A reference: the model does not change. <Term topic="facade-image">More</Term>
        </>
      }
      aside={
        laying === undefined && (
          <button
            type="button"
            className="button small"
            disabled={readOnly !== undefined}
            title={readOnly ?? "Lay a photo or a rectified image of this surface on it"}
            onClick={() => input.current?.click()}
          >
            Lay an image on it…
          </button>
        )
      }
    >
      <input
        ref={input}
        type="file"
        accept={IMAGE_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file !== undefined) setLaying({ file });
        }}
      />
      {images?.status === "error" && (
        <p className="import-problem" role="alert">
          The images cannot be listed: {images.message}{" "}
          <button type="button" className="link-button" onClick={images.retry}>
            Try again
          </button>
        </p>
      )}
      {laying === undefined && list.length === 0 && images?.status === "ok" && (
        <p className="muted section-empty">
          No image laid on it. A photo or a drawing of the facade helps to place its windows and
          doors.
        </p>
      )}
      {laying === undefined && list.length > 0 && (
        <ul className="terrain-layers">
          {list.map((image) => {
            const shown = facades.has(image.id);
            return (
              <li key={image.id}>
                <div className={shown ? "tree-class" : "tree-class layer-off"}>
                  <details className="terrain-layer">
                    <summary className="tree-row">
                      <Icon name="facade-image" size={16} />
                      <span className="tree-label">{image.name}</span>
                    </summary>
                    <p className="muted">
                      {image.source.title}, {image.width} × {image.height} px, laid with{" "}
                      {image.points.length} points by {image.addedBy},{" "}
                      {new Date(image.addedAt).toLocaleString()}.
                    </p>
                    <div className="import-actions">
                      <button
                        type="button"
                        className="button"
                        disabled={readOnly !== undefined || working}
                        title={
                          readOnly ?? "Click the points again, in the image and on the surface"
                        }
                        onClick={() => {
                          showFacade(image.id, undefined);
                          setLaying({ image });
                        }}
                      >
                        Match the points again
                      </button>
                      <button
                        type="button"
                        className="button"
                        disabled={readOnly !== undefined || working}
                        title={readOnly ?? "Lay it on the wall as a texture of the model"}
                        onClick={() => setTexturing(image)}
                      >
                        Lay as texture…
                      </button>
                      <button
                        type="button"
                        className="button"
                        disabled={readOnly !== undefined || working}
                        title="Removes the image from the view; the ledger keeps who laid and retired it."
                        onClick={() => void retire(image)}
                      >
                        Retire
                      </button>
                    </div>
                  </details>
                  <IconButton
                    icon={shown ? "eye" : "hidden"}
                    label={`Show ${image.name} in the 3D view`}
                    pressed={shown}
                    onClick={() => {
                      if (shown) {
                        hidden.current.add(image.id);
                        showFacade(image.id, undefined);
                      } else {
                        hidden.current.delete(image.id);
                        void layStored(image, frame).then(
                          (layer) => layer !== undefined && showFacade(image.id, layer),
                          (error: unknown) => setProblem(messageOf(error)),
                        );
                      }
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {texturing !== undefined && laying === undefined && (
        <TextureLaying
          key={texturing.id}
          objectid={objectid}
          image={texturing}
          frame={frame}
          bitmap={() => bitmapOf(texturing.id)}
          onNeedChangeSet={props.onNeedChangeSet}
          onStored={() => setVersion((n) => n + 1)}
          onClose={() => setTexturing(undefined)}
        />
      )}
      {laying !== undefined && (
        <PointMatcher
          key={"file" in laying ? laying.file.name : laying.image.id}
          objectid={objectid}
          frame={frame}
          laying={laying}
          onClose={() => setLaying(undefined)}
          onSaved={() => {
            setLaying(undefined);
            setVersion((n) => n + 1);
          }}
        />
      )}
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
    </Section>
  );
}

interface Pair {
  readonly image: Vec2;
  readonly at?: Vec3;
}

/** Click the same point in the image and on the surface; the image lies there as you go. */
function PointMatcher(props: {
  readonly objectid: string;
  readonly frame: PlaneFrame;
  readonly laying: { readonly file: File } | { readonly image: FacadeImage };
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const { frame, laying } = props;
  const stored = "image" in laying ? laying.image : undefined;
  const { requestPoint, showFacade } = useReferenceView();
  const [picture, setPicture] = useState<Picture>();
  const [pairs, setPairs] = useState<readonly Pair[]>(stored?.points ?? []);
  const [cursor, setCursor] = useState<Vec2>();
  const [name, setName] = useState(
    stored?.name ?? ("file" in laying ? laying.file.name.replace(/\.[^.]+$/, "") : ""),
  );
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = `preview:${props.objectid}`;
  usePendingActivity("Reading the image", picture === undefined && problem === undefined);
  usePendingActivity("Laying the facade image", busy);

  useEffect(() => {
    let current = true;
    const read = "file" in laying ? createImageBitmap(laying.file) : bitmapOf(laying.image.id);
    read.then(
      (bitmap) => current && setPicture(pictureOf(bitmap)),
      (error: unknown) => current && setProblem(`The image cannot be read: ${messageOf(error)}`),
    );
    return () => {
      current = false;
    };
  }, [laying]);

  // Whatever waits for a click on the surface, and the preview, go with the panel.
  useEffect(
    () => () => {
      requestPoint(undefined);
      showFacade(preview, undefined);
    },
    [requestPoint, showFacade, preview],
  );

  const matched: MatchedPoint[] = pairs.flatMap((p) =>
    p.at === undefined ? [] : [{ image: p.image, plane: onPlane(frame, p.at) }],
  );
  const map = matched.length >= 2 ? fitImageMap(matched) : undefined;
  // Beyond the four points a homography needs, each point can be checked against the others.
  const off = map === undefined || matched.length <= 4 ? [] : residuals(map, matched);

  useEffect(() => {
    if (picture === undefined) return;
    const drape = map === undefined ? undefined : drapeOf(frame, map, picture);
    showFacade(
      preview,
      drape === undefined ? undefined : { id: preview, opacity: 0.85, drapes: [drape] },
    );
  }, [map, picture, frame, preview, showFacade]);

  useEffect(() => {
    if (picture !== undefined && canvas.current !== null) {
      drawPicture(canvas.current, picture, pairs, cursor);
    }
  }, [picture, pairs, cursor]);

  function addPoint(image: Vec2) {
    const waiting = pairs.at(-1)?.at === undefined && pairs.length > 0;
    const index = waiting ? pairs.length - 1 : pairs.length;
    setPairs([...pairs.slice(0, index), { image }]);
    requestPoint({
      purpose: `Click point ${index + 1} on the surface, where it is in the image`,
      onPoint: (at) => {
        requestPoint(undefined);
        setPairs((current) =>
          current.map((p, i) => (i === index ? { image: p.image, at: onSurface(frame, at) } : p)),
        );
      },
    });
  }

  async function save() {
    if (picture === undefined || map === undefined) return;
    setBusy(true);
    setProblem(undefined);
    const points = pairs.flatMap((p) => (p.at === undefined ? [] : [{ image: p.image, at: p.at }]));
    const answer =
      stored !== undefined
        ? await send("PUT", `/facade-images/${stored.id}/points`, { points })
        : await upload(props.objectid, name, picture, points, (laying as { file: File }).file);
    setBusy(false);
    if (!answer.ok) {
      setProblem(answer.message);
      return;
    }
    props.onSaved();
  }

  const complete = pairs.filter((p) => p.at !== undefined).length;
  return (
    <div className="facade-matcher">
      <p className="muted">
        Click a point in the image, then the same point on the surface in the 3D view, such as a
        window's corner. Two points lay a rectified image; four or more also straighten a photo
        taken at an angle.
      </p>
      {picture === undefined ? (
        problem === undefined && <p className="muted">Reading the image…</p>
      ) : (
        <canvas
          ref={canvas}
          className="facade-picture"
          tabIndex={0}
          role="img"
          aria-label={`${name}: arrow keys move the cross, Enter marks a point there`}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            addPoint([
              ((e.clientX - box.left) / box.width) * picture.width,
              ((e.clientY - box.top) / box.height) * picture.height,
            ]);
          }}
          onFocus={(e) => {
            // The cross is for the keyboard: a click marks the point it is on.
            if (e.currentTarget.matches(":focus-visible")) {
              setCursor((c) => c ?? [picture.width / 2, picture.height / 2]);
            }
          }}
          onBlur={() => setCursor(undefined)}
          onKeyDown={(e) => {
            const step = (e.shiftKey ? 0.002 : 0.02) * Math.max(picture.width, picture.height);
            const moves: Record<string, Vec2> = {
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
              ArrowUp: [0, -step],
              ArrowDown: [0, step],
            };
            const move = moves[e.key];
            if (move !== undefined && cursor !== undefined) {
              e.preventDefault();
              setCursor([
                clamp(cursor[0] + move[0], 0, picture.width),
                clamp(cursor[1] + move[1], 0, picture.height),
              ]);
            } else if (e.key === "Enter" && cursor !== undefined) {
              e.preventDefault();
              addPoint(cursor);
            }
          }}
        />
      )}
      {pairs.length > 0 && (
        <ul className="facade-points">
          {pairs.map((pair, i) => (
            <li key={`${pair.image[0]},${pair.image[1]}`}>
              <span>
                {i + 1}. {Math.round(pair.image[0])}, {Math.round(pair.image[1])} px
                <span className="muted">
                  {" · "}
                  {pair.at === undefined
                    ? "click it on the surface"
                    : off[i] === undefined
                      ? "on the surface"
                      : `${formatOff(off[i])} from the others`}
                </span>
              </span>
              <IconButton
                icon="close"
                label={`Remove point ${i + 1}`}
                onClick={() => {
                  if (pair.at === undefined) requestPoint(undefined);
                  setPairs(pairs.filter((_, k) => k !== i));
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {complete >= 2 && map === undefined && (
        <p className="import-problem" role="alert">
          These points do not place the image: use points further apart, not all on one line.
        </p>
      )}
      {stored === undefined && (
        <label className="import-intent">
          <span className="muted">Name</span>
          <input
            className="input"
            value={name}
            required
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      <p className="muted">
        The image is recorded as a <Term topic="source">source</Term>: a survey of the surface, with
        its checksum.
      </p>
      {problem !== undefined && (
        <p className="import-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="import-actions">
        <button type="button" className="button" onClick={props.onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="button primary"
          disabled={busy || map === undefined || name.trim() === ""}
          onClick={() => void save()}
        >
          {stored === undefined ? "Lay the image" : "Keep these points"}
        </button>
      </div>
    </div>
  );
}

/** An image ready to show: its size in pixels, and a copy small enough to draw in 3D. */
interface Picture {
  readonly width: number;
  readonly height: number;
  readonly bitmap: ImageBitmap;
  readonly texture: HTMLCanvasElement;
}

function pictureOf(bitmap: ImageBitmap): Picture {
  return { width: bitmap.width, height: bitmap.height, bitmap, texture: textureCanvas(bitmap) };
}

/** The image and its points, numbered, and the keyboard's cross. */
function drawPicture(
  canvas: HTMLCanvasElement,
  picture: Picture,
  pairs: readonly Pair[],
  cursor: Vec2 | undefined,
) {
  // As wide as the panel and at most PANEL_HEIGHT tall, sharp on high-density screens.
  const fit = Math.min(
    (canvas.parentElement?.clientWidth ?? picture.width) / picture.width,
    PANEL_HEIGHT / picture.height,
  );
  canvas.style.width = `${picture.width * fit}px`;
  canvas.style.height = `${picture.height * fit}px`;
  const k = fit * window.devicePixelRatio;
  canvas.width = Math.max(1, Math.round(picture.width * k));
  canvas.height = Math.max(1, Math.round(picture.height * k));
  const context = canvas.getContext("2d");
  if (context === null) return;
  context.drawImage(picture.bitmap, 0, 0, canvas.width, canvas.height);
  const style = getComputedStyle(canvas);
  const colour = style.getPropertyValue("--color-viewport-reference").trim();
  // The page's background reads on the reference colour in both themes.
  const done = style.getPropertyValue("--color-bg").trim();
  const r = 7 * window.devicePixelRatio;
  context.font = `${11 * window.devicePixelRatio}px sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  pairs.forEach((pair, i) => {
    const [x, y] = [pair.image[0] * k, pair.image[1] * k];
    context.beginPath();
    context.arc(x, y, r, 0, 2 * Math.PI);
    context.fillStyle = colour;
    context.globalAlpha = pair.at === undefined ? 0.6 : 1;
    context.fill();
    context.globalAlpha = 1;
    context.fillStyle = done;
    context.fillText(String(i + 1), x, y);
  });
  if (cursor !== undefined) {
    const [x, y] = [cursor[0] * k, cursor[1] * k];
    context.strokeStyle = colour;
    context.lineWidth = window.devicePixelRatio;
    context.beginPath();
    context.moveTo(x - 3 * r, y);
    context.lineTo(x + 3 * r, y);
    context.moveTo(x, y - 3 * r);
    context.lineTo(x, y + 3 * r);
    context.stroke();
  }
}

/** The image laid on the plane where the map puts it, for the 3D view. */
function drapeOf(
  frame: PlaneFrame,
  map: NonNullable<ReturnType<typeof fitImageMap>>,
  picture: Picture,
): Drape | undefined {
  const grid = imageOnPlane(map, picture.width, picture.height);
  if (grid === undefined) return undefined;
  const corners = grid.plane.map((p) => offPlane(frame, p));
  const batch = surfaceMeshBatch(
    corners[0] ?? frame.origin,
    { id: 0, objectid: "facade-image", className: "facade-image" },
    "facade-image",
    corners,
    grid.indices,
  );
  return { batch, uvs: Float32Array.from(grid.uvs), image: picture.texture };
}

/** A stored image laid on its surface as its points say. */
async function layStored(image: FacadeImage, frame: PlaneFrame): Promise<ImageryLayer | undefined> {
  const picture = pictures.get(image.id) ?? bitmapOf(image.id).then(pictureOf);
  pictures.set(image.id, picture);
  picture.catch(() => pictures.delete(image.id));
  const map = fitImageMap(
    image.points.map((p) => ({ image: [p.image[0], p.image[1]], plane: onPlane(frame, p.at) })),
  );
  const drape = map === undefined ? undefined : drapeOf(frame, map, await picture);
  return drape === undefined ? undefined : { id: image.id, opacity: 1, drapes: [drape] };
}

/** Stored images read so far, by id: shown again without reading them again. */
const pictures = new Map<string, Promise<Picture>>();

async function bitmapOf(id: string): Promise<ImageBitmap> {
  const read = await getBytes(`/facade-images/${id}/image`);
  if (!read.ok) throw new Error(read.message);
  return createImageBitmap(new Blob([read.data]));
}

async function upload(
  surface: string,
  name: string,
  picture: Picture,
  points: readonly { image: Vec2; at: Vec3 }[],
  file: File,
): Promise<Sent<unknown>> {
  const sha256 = await sha256Of(new Uint8Array(await file.arrayBuffer()));
  const body = new FormData();
  body.set("image", file);
  body.set(
    "facade",
    JSON.stringify({
      name: name.trim(),
      surface,
      width: picture.width,
      height: picture.height,
      file: { name: file.name, sha256 },
      points,
    }),
  );
  return sendForm("/facade-images", body);
}

/** The surface's frame, when what the view shows of it is planar. */
function frameOf(surface: ReturnType<ReturnType<typeof useReferenceView>["surfaceOf"]>) {
  const [first] = surface?.corners ?? [];
  if (surface === undefined || first === undefined) return undefined;
  return planeFrameOf(surface.corners, surface.facing, groundFrame(first).up);
}

/** A point clicked near the surface, moved onto its plane. */
function onSurface(frame: PlaneFrame, at: Vec3): Vec3 {
  return offPlane(frame, onPlane(frame, at));
}

const formatOff = (metres: number | undefined) =>
  metres === undefined || !Number.isFinite(metres)
    ? "far"
    : metres < 0.01
      ? "less than 1 cm"
      : `${metres.toFixed(2)} m`;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
