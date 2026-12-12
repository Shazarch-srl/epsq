import { describe, expect, it } from "vitest";
import { accessRefusal } from "./editing.tsx";

describe("accessRefusal", () => {
  it("allows editing when a person is identified and the role may write", () => {
    expect(accessRefusal({ status: "ok", data: { person: { name: "Ada" } } })).toBeUndefined();
  });

  it("says access is being checked until the server answers", () => {
    expect(accessRefusal(undefined)).toBe("checking editing access");
    expect(accessRefusal({ status: "loading" })).toBe("checking editing access");
  });

  it("says why the check failed instead of blaming a missing person", () => {
    const message = "the EPSq server is not answering (HTTP 502).";
    const failed = accessRefusal({ status: "error", message, retry: () => {} });
    expect(failed).toBe(
      "editing access could not be checked: the EPSq server is not answering (HTTP 502)",
    );
  });

  it("refuses when nobody is identified", () => {
    expect(accessRefusal({ status: "ok", data: { person: null } })).toBe("no person is identified");
  });

  it("passes on the server's reason when the role may not write", () => {
    const data = { person: { name: "Ada" }, readOnly: "the database role may only read" };
    expect(accessRefusal({ status: "ok", data })).toBe("the database role may only read");
  });
});
