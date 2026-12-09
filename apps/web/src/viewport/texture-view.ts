/**
 * The model's textures in the 3D view (ADR-0025): the textured polygons of the features near
 * what the camera looks at, in the appearance theme the person chose, each drawn with its
 * image. The last drawn stays until its replacement is ready.
 */
import {
  distance,
  surfaceMeshBatch,
  type TexturedRings,
  texturedMesh,
  type Vec3,
} from "@epsq/geometry";
import { useEffect, useRef, useState } from "react";
import { get, getBytes } from "../api.ts";
import type { Drape, ImageryLayer } from "./viewport.ts";

/** The longest side (px) an image is drawn with in the 3D view: what graphics cards hold. */
export const TEXTURE_SIDE = 4096;
/** The area read around what the camera looks at, in metres: at least, and at most. */
const MIN_RADIUS = 150;
const MAX_RADIUS = 2000;

interface TexturedPolygon extends TexturedRings {
  /** The texture image the coordinates refer to. */
  readonly image: string;
}

/** An image ready to draw, at most TEXTURE_SIDE on its longer side. */
export function textureCanvas(bitmap: ImageBitmap): HTMLCanvasElement {
  const k = Math.min(1, TEXTURE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * k));
  canvas.height = Math.max(1, Math.round(bitmap.height * k));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Texture images read so far, by id: an image never changes once stored. */
const images = new Map<string, Promise<HTMLCanvasElement>>();

function imageOf(id: string): Promise<HTMLCanvasElement> {
  const known = images.get(id);
  if (known !== undefined) return known;
  const read = getBytes(`/textures/images/${id}`).then(async (answer) => {
    if (!answer.ok) throw new Error(answer.message);
    return textureCanvas(await createImageBitmap(new Blob([answer.data])));
  });
  images.set(id, read);
  read.catch(() => images.delete(id));
  return read;
}

/** The polygons drawn with each image, as one drape per image. */
async function drapesOf(polygons: readonly TexturedPolygon[]): Promise<Drape[]> {
  const byImage = Map.groupBy(polygons, (p) => p.image);
  return Promise.all(
    [...byImage].map(async ([image, textured]) => {
      const mesh = texturedMesh(textured);
      const origin = mesh.points[0] ?? [0, 0, 0];
      const feature = { id: 0, objectid: `texture-${image}`, className: "texture" };
      return {
        batch: surfaceMeshBatch(origin, feature, "texture", mesh.points, mesh.indices),
        uvs: Float32Array.from(mesh.uvs),
        image: await imageOf(image),
      };
    }),
  );
}

/**
 * Lay out the textures of the shown theme near the view for the view to draw with its other
 * imagery; answers what went wrong, if anything, and a retry.
 */
export function useModelTextures(args: {
  readonly shown: { readonly theme: string | null } | undefined;
  readonly view: { readonly target: Vec3; readonly reach: number } | undefined;
  /** Bumped by every commit: textures may have changed. */
  readonly version: number;
  readonly begin: (activity: string) => () => void;
}): { imagery: readonly ImageryLayer[]; problem: string | undefined; retry: () => void } {
  const { shown, view, version, begin } = args;
  const [imagery, setImagery] = useState<readonly ImageryLayer[]>([]);
  const [problem, setProblem] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  // The area read: moved only once the camera's target leaves its middle third.
  const [area, setArea] = useState<{ centre: Vec3; radius: number }>();
  const areaRef = useRef(area);
  areaRef.current = area;

  useEffect(() => {
    if (view === undefined) return;
    const radius = Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, view.reach * 1.5));
    const current = areaRef.current;
    if (
      current === undefined ||
      distance(current.centre, view.target) > current.radius / 3 ||
      radius > current.radius * 1.5 ||
      radius < current.radius / 3
    ) {
      setArea({ centre: view.target, radius });
    }
  }, [view]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` and `attempt` read anew.
  useEffect(() => {
    if (shown === undefined) {
      setImagery([]);
      setProblem(undefined);
      return;
    }
    if (area === undefined) return;
    const controller = new AbortController();
    const end = begin("Loading the model's textures");
    const theme = shown.theme === null ? "" : `&theme=${encodeURIComponent(shown.theme)}`;
    const path = `/textures?near=${area.centre.join(",")}&radius=${Math.round(area.radius)}${theme}`;
    void get<TexturedPolygon[]>(path, controller.signal)
      .then(async (answer) => {
        if (!answer.ok) throw new Error(answer.message);
        const drapes = await drapesOf(answer.data);
        if (controller.signal.aborted) return;
        setImagery(drapes.length === 0 ? [] : [{ id: "model-textures", opacity: 1, drapes }]);
        setProblem(undefined);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setProblem(error instanceof Error ? error.message : String(error));
        }
      })
      .finally(end);
    return () => {
      controller.abort();
      end();
    };
  }, [shown, area, version, attempt, begin]);

  return { imagery, problem, retry: () => setAttempt((n) => n + 1) };
}
