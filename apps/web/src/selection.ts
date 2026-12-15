/**
 * The editor's one selection (docs/ux/guidelines.md, "Selection across levels"): a feature of
 * the model by row id, one created in the change set, or a group of two or more features of
 * the model; and why a feature asked for by its identifier is not selected.
 */
import type { FeatureVersionRecord } from "@epsq/core";
import { useCallback, useState } from "react";
import { useTrackActivity } from "./activity.tsx";
import { get, type Resource } from "./api.ts";
import type { Member } from "./Completeness.tsx";

/** The selection and the ways to change it; `requestFrame` points the 3D view at it. */
export function useSelection(requestFrame: () => void) {
  const track = useTrackActivity();
  const [selectedId, setSelectedId] = useState<number>();
  const [selectedNew, setSelectedNew] = useState<string>();
  const [group, setGroup] = useState<readonly Member[]>([]);
  /** Why the feature asked for by its identifier is not selected; any selection clears it. */
  const [unfound, setUnfound] = useState<Resource<never>>();
  const select = useCallback((id: number | undefined) => {
    setSelectedId(id);
    setSelectedNew(undefined);
    setGroup([]);
    setUnfound(undefined);
  }, []);
  const selectNew = useCallback((objectid: string) => {
    setSelectedNew(objectid);
    setSelectedId(undefined);
    setGroup([]);
    setUnfound(undefined);
  }, []);

  /** Select the current version of a feature: commits give features new row ids. */
  const selectCurrent = useCallback(
    (target: string, frame = false): Promise<void> =>
      track("Finding the current version", async () => {
        const read = await get<FeatureVersionRecord[]>(
          `/history?objectid=${encodeURIComponent(target)}`,
        );
        const current = read.ok
          ? read.data.find((v) => v.terminationDate === undefined)
          : undefined;
        if (current === undefined) {
          select(undefined);
          setUnfound({
            status: "error",
            message: read.ok
              ? `“${target}” has no current version: it was retired, or it is not in this model.`
              : read.message,
            retry: () => void selectCurrent(target, frame),
          });
          return;
        }
        select(current.id);
        if (frame) requestFrame();
      }),
    [requestFrame, select, track],
  );

  /** Select these features; one alone is selected as itself, none clears the selection. */
  const selectMany = useCallback(
    (members: readonly Member[], frame = false) => {
      const unique = [...new Map(members.map((m) => [m.objectid, m])).values()];
      const [only] = unique;
      if (unique.length > 1) {
        setGroup(unique);
        setSelectedId(undefined);
        setSelectedNew(undefined);
        setUnfound(undefined);
      } else if (only?.id !== undefined) select(only.id);
      else if (only !== undefined) {
        void selectCurrent(only.objectid, frame);
        return;
      } else select(undefined);
      if (frame && unique.length > 0) requestFrame();
    },
    [requestFrame, select, selectCurrent],
  );

  return { selectedId, selectedNew, group, unfound, select, selectNew, selectCurrent, selectMany };
}
