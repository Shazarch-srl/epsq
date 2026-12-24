import type { Vec3 } from "@epsq/geometry";
import { useEffect, useState } from "react";
import { useBeginActivity } from "../activity.tsx";
import { transform } from "../crs-transform.ts";
import type { ContactSide } from "../part-contact.ts";
import type { PartSideTarget } from "./viewport.ts";

type Placement =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly targets: readonly PartSideTarget[] };
const LOADING = { status: "loading" } as const;

/** Place the stored sides once per drawing, using the same transform as the model. */
export function usePartSideView(sides: readonly ContactSide[] | undefined) {
  const begin = useBeginActivity();
  const [attempt, setAttempt] = useState(0);
  const [placed, setPlaced] = useState<{ sides: readonly ContactSide[]; result: Placement }>();
  const retry = () => {
    setPlaced(undefined);
    setAttempt((n) => n + 1);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry reads the same sides again.
  useEffect(() => {
    if (sides === undefined || sides.length === 0) return;
    const request = new AbortController();
    const end = begin("Locating the existing parts’ base edges");
    void placeSides(sides, request.signal)
      .then((targets) => {
        if (!request.signal.aborted) {
          setPlaced({
            sides,
            result: targets === undefined ? { status: "error" } : { status: "ready", targets },
          });
        }
      })
      .finally(end);
    return () => {
      request.abort();
      end();
    };
  }, [sides, attempt, begin]);
  const placement: Placement | undefined =
    sides === undefined || sides.length === 0
      ? undefined
      : placed?.sides === sides
        ? placed.result
        : LOADING;
  return { placement, retry };
}

async function placeSides(sides: readonly ContactSide[], signal: AbortSignal) {
  const vertices = await transform(
    sides.flatMap(({ ends }) => ends),
    "ecef",
    signal,
  );
  return vertices === undefined
    ? undefined
    : sides.map(
        (side, i): PartSideTarget => ({
          side,
          // Two back for each side: transform answers for every point sent.
          ends: [vertices[i * 2] as Vec3, vertices[i * 2 + 1] as Vec3],
        }),
      );
}
