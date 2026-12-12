import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { identityFrom } from "./identity.ts";

describe("identityFrom", () => {
  it("makes every request the desktop's person when they come with the shell's secret", () => {
    expect(identityFrom({ person: "Ada Lovelace", accessToken: "secret" })).toMatchObject({
      ok: true,
      value: { person: "Ada Lovelace", accessToken: "secret" },
    });
  });

  it("refuses a desktop person without a secret, for anyone could act as them", () => {
    expect(identityFrom({ person: "Ada Lovelace" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/EPSQ_PERSON needs EPSQ_ACCESS_TOKEN/),
    });
  });

  it("makes every request the development person when no desktop started the server", () => {
    expect(identityFrom({ devPerson: "Local developer" })).toMatchObject({
      ok: true,
      value: { person: "Local developer" },
    });
  });

  it("names nobody when nothing names a person", () => {
    const identity = identityFrom({});
    expect(identity).toMatchObject({
      ok: true,
      value: { summary: expect.stringMatching(/read-only/) },
    });
    if (identity.ok) expect(identity.value.person).toBeUndefined();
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
