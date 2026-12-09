import type { Shell3 } from "./openings.ts";

/**
 * Why none of the shells read (a feature and what contains it) has a wall that takes openings,
 * in words a person can act on. The tool places openings in an LoD 3 copy of the LoD 2 shell
 * (ADR-0024), so a shell modelled in LoD 3 alone, as BIM conversions are, says so.
 */
export function noWallForOpenings(shells: readonly Shell3[]): string {
  const lod3Only = shells.some((shell) =>
    shell.surfaces.some((s) => s.lod2.length === 0 && s.lod3.length > 0),
  );
  return lod3Only
    ? "Its walls have an LoD 3 shape and no LoD 2 one. The tool puts openings in an LoD 3 copy of the LoD 2 shell, so it does not change an LoD 3 made elsewhere yet."
    : "It has no wall that takes openings: they go in outer walls made of one vertical polygon. If it has building parts, select one, or select a wall.";
}
