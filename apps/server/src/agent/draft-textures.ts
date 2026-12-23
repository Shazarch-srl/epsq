/** The textures on a surface as an open draft leaves them, for the agent's tools. */
import { collectTextures, type Operation, type StoredTexture } from "@epsq/core";

/** The themes `surface` has a texture in, once the draft's operations are in. */
export function themesInDraft(
  stored: readonly StoredTexture[],
  surface: string,
  drafted: readonly Pick<Operation, "name" | "params">[],
): string[] {
  const themes = new Set(themesStored(stored, surface));
  for (const { objectid, theme, image } of collectTextures(drafted)) {
    if (objectid !== surface) continue;
    if (image === undefined) themes.delete(theme);
    else themes.add(theme);
  }
  return [...themes];
}

/** The named themes `surface` has a committed texture in; an operation names no other. */
export const themesStored = (stored: readonly StoredTexture[], surface: string): string[] => [
  ...new Set(stored.flatMap((t) => (t.surface === surface && t.theme !== null ? [t.theme] : []))),
];
