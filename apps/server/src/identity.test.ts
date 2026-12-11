import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { identityFrom } from "./identity.ts";

const headers = (entries: Record<string, string> = {}) => new Headers(entries);

describe("identityFrom", () => {
  it("names the person a proxy's header names", () => {
    const identity = identityFrom({ authHeader: "X-Forwarded-User" });
    if (!identity.ok) throw new Error(identity.error);
    expect(identity.value.identify(headers({ "X-Forwarded-User": " Ada " }))).toBe("Ada");
    expect(identity.value.identify(headers())).toBeUndefined();
  });

  it("makes every request the desktop's person when it comes with the shell's secret", () => {
    const identity = identityFrom({ person: "Ada Lovelace", accessToken: "secret" });
    expect(identity).toMatchObject({ ok: true, value: { accessToken: "secret" } });
    if (identity.ok) expect(identity.value.identify(headers())).toBe("Ada Lovelace");
  });

  it("refuses a desktop person without a secret, for anyone could act as them", () => {
    expect(identityFrom({ person: "Ada Lovelace" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/EPSQ_PERSON needs EPSQ_ACCESS_TOKEN/),
    });
  });

  it("refuses a desktop person beside a proxy's header", () => {
    expect(
      identityFrom({ person: "Ada", accessToken: "secret", authHeader: "X-Forwarded-User" }),
    ).toMatchObject({ ok: false, error: expect.stringMatching(/set one/) });
  });

  it("identifies nobody when nothing names a person", () => {
    const identity = identityFrom({});
    expect(identity).toMatchObject({
      ok: true,
      value: { summary: expect.stringMatching(/read-only/) },
    });
    if (identity.ok) expect(identity.value.identify(headers())).toBeUndefined();
  });
});

describe("a server that answers only its shell", () => {
  const app = createApp({ version: "test", accessToken: "launch-secret" });

  it("answers a request carrying the secret", async () => {
    const response = await app.request("/health", {
      headers: { Authorization: "Bearer launch-secret" },
    });
    expect(response.status).toBe(200);
  });

  it("refuses a request without the secret or with another", async () => {
    expect((await app.request("/health")).status).toBe(401);
    const wrong = await app.request("/health", { headers: { Authorization: "Bearer guess" } });
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual({
      error: "This server answers only the application that started it.",
    });
  });
});
