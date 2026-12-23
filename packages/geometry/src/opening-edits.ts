/**
 * Edits to a feature's openings (ADR-0024), wall by wall, before `shapeOpenings` cuts them into
 * its LoD 3 shell: the editor's opening tool and the agent's `openings` proposal share them.
 */
import type { Opening, Shell3 } from "./openings.ts";

/** The openings of each wall, by wall objectid. */
export type WallOpenings = ReadonlyMap<string, readonly Opening[]>;

/** `openings` with `placed` in `wall`, each in place of the one there with its objectid. */
export function withOpenings(
  openings: WallOpenings,
  wall: string,
  placed: readonly Opening[],
): WallOpenings {
  const ids = new Set(placed.map((o) => o.objectid));
  const others = (openings.get(wall) ?? []).filter((o) => !ids.has(o.objectid));
  return new Map(openings).set(wall, [...others, ...placed]);
}

/** `openings` without those named by objectid. */
export function withoutOpenings(
  openings: WallOpenings,
  objectids: readonly string[],
): WallOpenings {
  return new Map(
    [...openings].map(([wall, list]) => [
      wall,
      list.filter((o) => !objectids.includes(o.objectid)),
    ]),
  );
}

/**
 * Whether `openings` leave a feature as it is committed: with none, and no committed LoD 3
 * shell to end. A change set's reshape is then taken back, so it writes no empty version.
 */
export function leavesAsCommitted(committed: Shell3, openings: WallOpenings): boolean {
  return (
    committed.surfaces.every((s) => s.lod3.length === 0) &&
    [...openings.values()].every((list) => list.length === 0)
  );
}
