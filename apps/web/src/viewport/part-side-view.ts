import { useEffect, useState } from "react";
import { useBeginActivity } from "../activity.tsx";
import { transform } from "../crs-transform.ts";
import type { ContactSide } from "../part-contact.ts";
import type { PartSideTarget } from "./viewport.ts";

const SIDES_PER_TRANSFORM = 10_000; // /transform takes up to 20,000 endpoints.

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
  const targets: PartSideTarget[] = [];
  for (let i = 0; i < sides.length; i += SIDES_PER_TRANSFORM) {
    if (signal.aborted) return undefined;
    const batch = sides.slice(i, i + SIDES_PER_TRANSFORM);
    const vertices = await transform(
      batch.flatMap(({ ends }) => ends),
      "ecef",
      signal,
    );
    if (vertices === undefined || vertices.length !== batch.length * 2) return undefined;
    for (const [j, side] of batch.entries()) {
      const a = vertices[j * 2];
      const b = vertices[j * 2 + 1];
      if (a === undefined || b === undefined) return undefined;
      targets.push({ side, ends: [a, b] });
    }
  }
  return targets;
}
