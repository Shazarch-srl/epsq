import { describe, expect, it } from "vitest";
import { failureMessage } from "./failure-message.ts";

describe("failureMessage", () => {
  it("keeps an error's message, and the text of what is not an error", () => {
    expect(failureMessage(new Error("too many clients already"))).toBe("too many clients already");
    expect(failureMessage("stopped")).toBe("stopped");
  });

  it("says why a host refused, though Node reports its addresses together without a message", () => {
    const refused = new AggregateError([
      new Error("connect ECONNREFUSED ::1:5432"),
      new Error("connect ECONNREFUSED 127.0.0.1:5432"),
    ]);
    expect(refused.message).toBe("");
    expect(failureMessage(refused)).toBe("connect ECONNREFUSED ::1:5432");
  });
});
