/**
 * The ground under what a tool draws, read from the terrain layer that covers it (ADR-0021):
 * its lowest height is the base suggested, until the person types another.
 */
import type { Vec2 } from "@epsq/geometry";
import { useCallback, useRef, useState } from "react";
import { useTrackActivity } from "./activity.tsx";
import { send } from "./api.ts";
import type { GroundReading } from "./api-types.ts";

/** The heights read, if a layer covers the place, and whether the base is their lowest. */
export interface Ground {
  readonly reading: GroundReading | undefined;
  readonly applied: boolean;
}

const NO_GROUND: Ground = { reading: undefined, applied: false };

/** The base height a reading suggests, as the tool's field shows it. */
export const suggestedBase = (reading: GroundReading) => reading.lowest.toFixed(2);

/** Reads the ground for a tool; `suggest` takes the base height it gives. */
export function useGroundReading(suggest: (base: string) => void) {
  const track = useTrackActivity();
  const [ground, setGround] = useState(NO_GROUND);
  const run = useRef(0);
  const suggesting = useRef(suggest);
  suggesting.current = suggest;
  /** The base was typed since the last reading began: it is not replaced. */
  const typed = useRef(false);

  const read = useCallback(
    async (points: readonly Vec2[], source: "terrain" | "shared side" = "terrain") => {
      const mine = ++run.current;
      typed.current = false;
      setGround(NO_GROUND);
      const sent = await track("Reading the ground from the terrain", () =>
        send<GroundReading | null>("POST", "/terrains/ground", { points }),
      );
      if (mine !== run.current || !sent.ok || sent.data === null) return;
      const applied = !typed.current && source === "terrain";
      setGround({ reading: sent.data, applied });
      if (applied) suggesting.current(suggestedBase(sent.data));
    },
    [track],
  );
  return {
    ground,
    read,
    /** Forget the reading, and one on its way; or put back an earlier one. */
    reset: useCallback((to: Ground = NO_GROUND) => {
      run.current++;
      setGround(to);
    }, []),
    /** The base was typed: it no longer comes from the terrain. */
    leave: useCallback(() => {
      typed.current = true;
      setGround((now) => ({ ...now, applied: false }));
    }, []),
    /** Take the base from the reading again. */
    use() {
      if (ground.reading === undefined) return;
      typed.current = true;
      setGround({ ...ground, applied: true });
      suggesting.current(suggestedBase(ground.reading));
    },
  };
}
