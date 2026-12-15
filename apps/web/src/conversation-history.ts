/**
 * The Assistant's past conversations (docs/architecture/llm-tools.md, "Assistant"): starting a
 * new conversation puts the one under way away rather than losing it, and a past one can be
 * reopened, which puts the one under way away in its turn, or forgotten. The latest come
 * first, and only the latest are kept. Pure, so the conversation hook keeps it and its tests
 * read it.
 */
import type { Exchange } from "./conversation.ts";

/** A conversation put away: when, and what was asked and answered. */
export interface PastConversation {
  readonly id: string;
  /** When it was put away, as an ISO 8601 time. */
  readonly ended: string;
  readonly exchanges: readonly Exchange[];
}

/** Past conversations kept, the latest. */
export const PAST_KEPT = 20;

/**
 * `past` with `exchanges` put away first, as `id` at `now`; as it was when there is nothing
 * to put away. Only the latest `PAST_KEPT` are kept.
 */
export function putAway(
  past: readonly PastConversation[],
  exchanges: readonly Exchange[],
  at: { readonly id: string; readonly now: string },
): readonly PastConversation[] {
  if (exchanges.length === 0) return past;
  return [{ id: at.id, ended: at.now, exchanges }, ...past].slice(0, PAST_KEPT);
}

/** The past conversation `id`, and `past` without it; none when `past` does not hold it. */
export function takeOut(
  past: readonly PastConversation[],
  id: string,
): { readonly taken: PastConversation | undefined; readonly rest: readonly PastConversation[] } {
  return { taken: past.find((c) => c.id === id), rest: past.filter((c) => c.id !== id) };
}

/** What names a conversation: its first question. */
export const titleOf = (conversation: PastConversation): string =>
  conversation.exchanges[0]?.question ?? "";

/**
 * The past conversations kept from an earlier visit, as `saved` holds them; those that are
 * not whole conversations are left out.
 */
export function restorePast(saved: unknown): readonly PastConversation[] {
  if (!Array.isArray(saved)) return [];
  return saved.filter(isPast).slice(0, PAST_KEPT);
}

function isPast(value: unknown): value is PastConversation {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.id === "string" &&
    typeof c.ended === "string" &&
    Array.isArray(c.exchanges) &&
    c.exchanges.length > 0
  );
}
