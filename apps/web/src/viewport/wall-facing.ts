/**
 * Looking at a wall straight on from outside, with what stands before it cut away: the wall the
 * openings tool places in (ADR-0024), or the surface a facade image's points are matched on
 * (ADR-0022), as soon as the matching starts and again on F.
 */
import { type RefObject, useEffect } from "react";
import type { Opener } from "../openings.tsx";
import { useReferenceView } from "../reference-view.tsx";
import type { Tool } from "./ToolBar.tsx";
import type { PointerRay, Viewport } from "./viewport.ts";

/** F while a wall is under way, facing it; undefined when none is and F frames the selection. */
export function useWallFacing(args: {
  readonly viewport: RefObject<Viewport | undefined>;
  readonly opener: Opener;
  /** The last line of sight over the view: the wall to face once the pointer is on a button. */
  readonly lastWallRay: RefObject<PointerRay | undefined>;
}): Tool | undefined {
  const { viewport, opener, lastWallRay } = args;
  const { matchedSurface, surfaceOf } = useReferenceView();
  const openingsOpen = opener.target !== undefined;
  // The wall an opening is placed in, or the one under the pointer.
  const faceOpening = () => {
    const wall = opener.wallToFace(lastWallRay.current);
    if (wall !== undefined) viewport.current?.faceWall(wall);
  };
  const faceMatched = () => {
    const shown = matchedSurface === undefined ? undefined : surfaceOf(matchedSurface);
    if (shown !== undefined) {
      viewport.current?.faceWall({ corners: shown.corners, outwards: shown.facing });
    }
  };
  // Once neither is under way, nothing is cut away before a wall any more.
  const facing = openingsOpen || matchedSurface !== undefined;
  useEffect(() => {
    if (!facing) viewport.current?.faceWall(undefined);
  }, [facing, viewport]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: faces once when the matching starts.
  useEffect(() => {
    if (matchedSurface !== undefined) faceMatched();
  }, [matchedSurface]);
  const { faceRequests } = opener;
  // biome-ignore lint/correctness/useExhaustiveDependencies: each request from the panel looks once.
  useEffect(() => {
    if (faceRequests > 0) faceOpening();
  }, [faceRequests]);
  if (openingsOpen) {
    return { name: "Look at the wall from outside", icon: "frame", key: "f", run: faceOpening };
  }
  return matchedSurface === undefined
    ? undefined
    : { name: "Look at the surface from outside", icon: "frame", key: "f", run: faceMatched };
}
