import { describe, expect, it } from "vitest";
import type { Exchange } from "./conversation.ts";
import {
  PAST_KEPT,
  type PastConversation,
  putAway,
  restorePast,
  takeOut,
  titleOf,
} from "./conversation-history.ts";

const exchange = (question: string): Exchange => ({
  question,
  selected: [],
  answer: { steps: [], reply: `About ${question}` },
});
const at = (id: string) => ({ id, now: "2026-12-15T10:00:00.000Z" });

describe("past conversations", () => {
  it("puts the conversation under way away first, named by its first question", () => {
    const once = putAway([], [exchange("Which roofs?"), exchange("And heights?")], at("a"));
    const twice = putAway(once, [exchange("Select the bridges")], at("b"));
    expect(twice.map((c) => c.id)).toEqual(["b", "a"]);
    expect(titleOf(twice[1] as PastConversation)).toBe("Which roofs?");
  });

  it("puts nothing away when nothing was asked", () => {
    const past = putAway([], [exchange("Which roofs?")], at("a"));
    expect(putAway(past, [], at("b"))).toBe(past);
  });

  it("keeps only the latest conversations", () => {
    let past: readonly PastConversation[] = [];
    for (let i = 0; i <= PAST_KEPT; i++) past = putAway(past, [exchange(`Q${i}`)], at(`${i}`));
    expect(past).toHaveLength(PAST_KEPT);
    expect(past[0]?.id).toBe(`${PAST_KEPT}`);
    expect(past.some((c) => c.id === "0")).toBe(false);
  });

  it("takes a past conversation out to reopen it", () => {
    const past = putAway(putAway([], [exchange("A")], at("a")), [exchange("B")], at("b"));
    const { taken, rest } = takeOut(past, "a");
    expect(taken?.exchanges[0]?.question).toBe("A");
    expect(rest.map((c) => c.id)).toEqual(["b"]);
  });

  it("takes out nothing for a conversation it does not hold", () => {
    const past = putAway([], [exchange("A")], at("a"));
    expect(takeOut(past, "gone")).toEqual({ taken: undefined, rest: past });
  });

  it("restores the conversations kept from an earlier visit, leaving out what is not one", () => {
    const past = putAway([], [exchange("A")], at("a"));
    const kept = JSON.parse(
      JSON.stringify([...past, { id: "x" }, { id: "y", ended: "", exchanges: [] }]),
    );
    expect(restorePast(kept)).toEqual(past);
    expect(restorePast("nonsense")).toEqual([]);
  });
});
