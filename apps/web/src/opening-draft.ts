/**
 * An opening as its panel holds it, sizes and repeats still as typed (`openings.tsx`): a new
 * one's fields, and what the typed text says.
 */
import type { OpeningKind } from "@epsq/geometry";

/** The opening being placed or corrected, its sizes and repeats as typed. */
export interface OpeningDraft {
  readonly wall: string;
  readonly objectid: string;
  readonly isNew: boolean;
  readonly kind: OpeningKind;
  readonly offset: string;
  readonly sill: string;
  readonly width: string;
  readonly height: string;
  readonly across: string;
  readonly acrossEvery: string;
  readonly up: string;
  readonly upEvery: string;
}

/** A typed length in metres; NaN when empty or not a number. */
export const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

/** A new opening's fields: empty, or with the size last given to its kind. */
export const blank = (
  kind: OpeningKind,
  wall: string,
  size?: { width: string; height: string },
) => ({
  wall,
  objectid: `epsq-${crypto.randomUUID()}`,
  isNew: true,
  kind,
  offset: "",
  sill: "",
  width: size?.width ?? "",
  height: size?.height ?? "",
  across: "1",
  acrossEvery: "",
  up: "1",
  upEvery: "",
});

/** Whether its size is known, so one click places it. */
export const sizedDraft = (draft: OpeningDraft | undefined) =>
  draft !== undefined && [draft.width, draft.height].every((t) => num(t) > 0);

/** The typed repeats, or what is wrong with them: whole counts, and a distance for more than one. */
export function repeatsOf(draft: OpeningDraft) {
  const line = (count: string, every: string, which: string) => {
    const n = num(count);
    if (!Number.isInteger(n) || n < 1) {
      return { ok: false as const, problem: `Enter how many go ${which}: 1 or more.` };
    }
    const d = n === 1 ? 0 : num(every);
    if (!Number.isFinite(d) || (n > 1 && d === 0)) {
      return { ok: false as const, problem: `Enter how far apart they are ${which}, in metres.` };
    }
    return { ok: true as const, repeat: { count: n, every: d } };
  };
  const across = line(draft.across, draft.acrossEvery, "across");
  if (!across.ok) return across;
  const up = line(draft.up, draft.upEvery, "up");
  if (!up.ok) return up;
  return { ok: true as const, across: across.repeat, up: up.repeat };
}
