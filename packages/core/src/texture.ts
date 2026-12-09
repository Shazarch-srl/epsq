/**
 * Textures as model content (ADR-0025): a change set lays a rectified facade image on a
 * boundary surface, in an appearance theme, or takes the theme's texture off it. The commit
 * writes it to 3DCityDB's appearance tables (OGC 20-010, Appearance).
 */
import type { TextureMap } from "@epsq/geometry";
import type { Operation } from "./change-set.ts";

/** Lay a rectified facade image on a surface in a theme; without `image`, take it off. */
export interface TextureSurfaceParams {
  /** The boundary surface, a wall mostly. */
  readonly objectid: string;
  /** The appearance theme, e.g. "Facade photos" (`app:theme`). */
  readonly theme: string;
  /** The facade image (`epsq.facade_image`), rectified to the surface's plane. */
  readonly image?: string;
}

/** Drop a pending texture of a surface in a theme, as if it had never been laid. */
export interface RevertTextureParams {
  readonly objectid: string;
  readonly theme: string;
}

/** Longest theme name: a label, not a text. */
const MAX_THEME = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Why `params` cannot lay or drop a texture; undefined when they can. */
export function textureProblem(params: Readonly<Record<string, unknown>>): string | undefined {
  const { objectid, theme, image } = params;
  if (typeof objectid !== "string" || objectid === "") return "objectid is required.";
  if (typeof theme !== "string" || theme.trim() === "" || theme.length > MAX_THEME) {
    return `theme must name the appearance in 1 to ${MAX_THEME} characters.`;
  }
  if (theme !== theme.trim()) return "theme must not start or end with spaces.";
  if (image !== undefined && (typeof image !== "string" || !UUID.test(image))) {
    return "image must be the id of a facade image.";
  }
  return undefined;
}

/** A texture on a stored geometry of a surface, as the checks before commit read it. */
export interface StoredTexture {
  /** The top-level feature whose appearance holds it. */
  readonly top: string;
  /** The feature whose geometry it maps: a wall, a window… */
  readonly surface: string;
  /** The geometry property, e.g. `core:lod2MultiSurface`. */
  readonly property: string;
  readonly theme: string | null;
  /** The affine map its coordinates follow, when they do: what a new ring can be given. */
  readonly map?: TextureMap;
}

const keyOf = (p: RevertTextureParams) => JSON.stringify([p.objectid, p.theme]);

/**
 * The texture each surface ends up with in each theme: later operations win, and a revert
 * drops the surface's pending one. Operations come from a journal, so they were parsed when
 * appended.
 */
export function collectTextures(
  operations: readonly Pick<Operation, "name" | "params">[],
): TextureSurfaceParams[] {
  const textures = new Map<string, TextureSurfaceParams>();
  for (const { name, params } of operations) {
    if (name === "texture-surface") {
      const texture = params as unknown as TextureSurfaceParams;
      textures.set(keyOf(texture), texture);
    }
    if (name === "revert-texture") textures.delete(keyOf(params as unknown as RevertTextureParams));
  }
  return [...textures.values()];
}
