/**
 * Lay a facade image on its surface as a texture of the model (ADR-0025): a photo is first
 * rectified onto the surface's plane and kept as an image derived from it; then a
 * `texture-surface` operation in the open change set lays it, in a theme, with its source.
 */
import {
  fitImageMap,
  offPlane,
  onPlane,
  type Pixels,
  type PlaneFrame,
  rectificationOf,
  rectifiedCorners,
  rectifyPixels,
  type Vec3,
} from "@epsq/geometry";
import { useEffect, useState } from "react";
import { usePendingActivity } from "./activity.tsx";
import { sendForm, useResource } from "./api.ts";
import type { FacadeImage, TextureTheme } from "./api-types.ts";
import { useEditing } from "./editing.tsx";
import { Term } from "./help.tsx";
import { useReferenceView } from "./reference-view.tsx";
import { sha256Of } from "./vector-import.ts";
import { textureCanvas } from "./viewport/texture-view.ts";

/** The longer side (px) of a rectified image: facade detail, light in the database and exports. */
const RECTIFIED_SIDE = 2048;
const THEME_KEY = "epsq.textureTheme";
const DEFAULT_THEME = "Facade photos";

/** Lay `image` on surface `objectid` as a texture, or take the theme's texture off it. */
export function TextureLaying(props: {
  readonly objectid: string;
  readonly image: FacadeImage;
  readonly frame: PlaneFrame;
  readonly bitmap: () => Promise<ImageBitmap>;
  readonly onNeedChangeSet: (purpose: string, then: () => void) => void;
  /** A rectified copy was stored beside the photo. */
  readonly onStored: () => void;
  readonly onClose: () => void;
}) {
  const { objectid, image, frame } = props;
  const editing = useEditing();
  const { surfaceOf } = useReferenceView();
  const themes = useResource<TextureTheme[]>("/textures/themes", "Loading the texture themes");
  const known = themes?.status === "ok" ? themes.data.flatMap((t) => t.theme ?? []) : [];
  const [typed, setTyped] = useState<string>();
  const theme = (typed ?? localStorage.getItem(THEME_KEY) ?? known[0] ?? DEFAULT_THEME).trim();
  const [step, setStep] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [laid, setLaid] = useState<"laid" | "off">();
  /** The photo's rectified copy, once stored: a second attempt lays it again. */
  const [rectified, setRectified] = useState<FacadeImage>();
  /** What to do once the change set asked for is open. */
  const [queued, setQueued] = useState<"lay" | "off">();
  usePendingActivity(step ?? "", step !== undefined);

  async function lay() {
    setProblem(undefined);
    setStep("Rectifying the photo onto the wall");
    // Let the view say so before the work holds the page.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const texture =
      rectified ??
      (image.source.kind === "derived"
        ? image
        : await rectifiedCopy({ image, frame, bitmap: await props.bitmap(), surfaceOf, objectid }));
    if (typeof texture === "string") return fail(texture);
    if (texture !== image && texture !== rectified) {
      setRectified(texture);
      props.onStored();
    }
    setStep("Laying the texture");
    if (!(await editing.addSource(texture.source.id))) return fail(undefined);
    if (!(await editing.textureSurface({ objectid, theme, image: texture.id }))) {
      return fail(undefined);
    }
    localStorage.setItem(THEME_KEY, theme);
    setStep(undefined);
    setLaid("laid");
  }

  async function takeOff() {
    setProblem(undefined);
    setStep("Taking the texture off");
    if (!(await editing.textureSurface({ objectid, theme }))) return fail(undefined);
    setStep(undefined);
    setLaid("off");
  }

  /** Stop with a problem; the editing context words its own. */
  function fail(message: string | undefined) {
    setStep(undefined);
    if (message !== undefined) setProblem(message);
  }

  // Run what waited for the change set only once it is open: the request goes to it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `lay` and `takeOff` read anew.
  useEffect(() => {
    if (queued === undefined || !editing.canEdit) return;
    setQueued(undefined);
    void (queued === "lay" ? lay() : takeOff());
  }, [queued, editing.canEdit]);
  const run = (purpose: string, action: "lay" | "off") => {
    if (editing.canEdit) void (action === "lay" ? lay() : takeOff());
    else props.onNeedChangeSet(purpose, () => setQueued(action));
  };
  const disabled = editing.readOnly !== undefined || step !== undefined || theme === "";
  return (
    <div className="facade-matcher">
      <p className="muted">
        Lays the image on this wall and on the windows and doors in it as a{" "}
        <Term topic="texture">texture</Term> of the model, in the open change set.{" "}
        {image.source.kind === "derived"
          ? "It is already rectified to the wall."
          : "The photo is first straightened onto the wall's plane and kept as an image derived from it."}
      </p>
      <label className="import-intent">
        <span className="muted">Theme</span>
        <input
          className="input"
          list="texture-themes"
          value={typed ?? theme}
          required
          onChange={(e) => setTyped(e.target.value)}
        />
        <datalist id="texture-themes">
          {known.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </label>
      {laid !== undefined && (
        <p className="muted" role="status">
          {laid === "laid" ? "Laid" : "Taken off"} in the change set: the model changes when it is
          committed.
        </p>
      )}
      {(problem ?? editing.problem) !== undefined && step === undefined && (
        <p className="import-problem" role="alert">
          {problem ?? editing.problem}
        </p>
      )}
      <div className="import-actions">
        <button type="button" className="button" onClick={props.onClose}>
          Close
        </button>
        <button
          type="button"
          className="button"
          disabled={disabled}
          title={editing.readOnly ?? `Take this wall's texture in ${theme} off`}
          onClick={() => run("Taking a texture off", "off")}
        >
          Take the texture off
        </button>
        <button
          type="button"
          className="button primary"
          disabled={disabled}
          title={editing.readOnly ?? "Lay the image on the wall as a texture"}
          onClick={() => run("Laying a texture", "lay")}
        >
          Lay as texture
        </button>
      </div>
    </div>
  );
}

/**
 * The photo rectified onto the surface's plane over the surface's extent, stored as a facade
 * image derived from it with its four corners as points; a problem in words otherwise.
 */
async function rectifiedCopy(args: {
  readonly image: FacadeImage;
  readonly frame: PlaneFrame;
  readonly bitmap: ImageBitmap;
  readonly surfaceOf: ReturnType<typeof useReferenceView>["surfaceOf"];
  readonly objectid: string;
}): Promise<FacadeImage | string> {
  const { image, frame, bitmap } = args;
  const canvas = textureCanvas(bitmap);
  const k = canvas.width / image.width;
  const map = fitImageMap(
    image.points.map((p) => ({
      image: [p.image[0] * k, p.image[1] * k],
      plane: onPlane(frame, p.at),
    })),
  );
  const corners = args.surfaceOf(args.objectid)?.corners ?? [];
  const box =
    map === undefined
      ? undefined
      : rectificationOf(
          map,
          corners.map((c) => onPlane(frame, c)),
          RECTIFIED_SIDE,
        );
  const context = canvas.getContext("2d");
  if (map === undefined || box === undefined || context === null) {
    return "The photo cannot be straightened onto this wall: match its points again, further apart.";
  }
  const photo: Pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = rectifyPixels(photo, map, box);
  const out = document.createElement("canvas");
  [out.width, out.height] = [pixels.width, pixels.height];
  out
    .getContext("2d")
    ?.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width), 0, 0);
  // Where the photo does not reach the wall stays transparent: PNG keeps it, JPEG is lighter.
  const opaque = pixels.data.every((v, i) => i % 4 !== 3 || v === 255);
  const type = opaque ? "image/jpeg" : "image/png";
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, type, 0.9));
  if (blob === null) return "The rectified image cannot be encoded by this browser.";
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const name = `${image.name}, rectified`;
  const file = `${name.replace(/[^\w.-]+/g, "-")}.${opaque ? "jpg" : "png"}`;
  const body = new FormData();
  body.set("image", new File([bytes], file, { type }));
  body.set(
    "facade",
    JSON.stringify({
      name,
      surface: args.objectid,
      width: pixels.width,
      height: pixels.height,
      file: { name: file, sha256: await sha256Of(bytes) },
      points: rectifiedCorners(box).map((c) => ({
        image: c.image,
        at: offPlane(frame, c.plane) as Vec3,
      })),
      rectifiedFrom: image.id,
    }),
  );
  const stored = await sendForm<FacadeImage>("/facade-images", body);
  return stored.ok ? stored.data : `The rectified image cannot be stored: ${stored.message}`;
}
