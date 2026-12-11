/**
 * Who makes each request, from the server's settings: an authenticating proxy's header in a
 * served stack (ADR-0011), the workstation's person on the desktop (ADR-0031), or a fixed person
 * in development.
 */
import { timingSafeEqual } from "node:crypto";
import { err, ok, type Result } from "@epsq/core";
import type { MiddlewareHandler } from "hono";

/** The settings that name people (EPSQ_AUTH_HEADER, EPSQ_PERSON, EPSQ_ACCESS_TOKEN, …). */
export interface IdentitySettings {
  /** The header in which an authenticating proxy names the signed-in person. */
  readonly authHeader?: string;
  /** The person every request is made by on the desktop; needs `accessToken`. */
  readonly person?: string;
  /** The secret every request must carry: only the shell that started the server has it. */
  readonly accessToken?: string;
  /** The person every request is made by in development. */
  readonly devPerson?: string;
}

/** How the server identifies people. */
export interface Identity {
  /** The person making a request; undefined when nobody is identified. */
  readonly identify: (headers: Headers) => string | undefined;
  /** The secret every request must carry, when there is one. */
  readonly accessToken?: string;
  /** Where people come from, for the log. */
  readonly summary: string;
}

/** The identity the settings describe, or why they contradict each other. */
export function identityFrom(settings: IdentitySettings): Result<Identity, string> {
  const { authHeader, person, accessToken, devPerson } = settings;
  const token = accessToken === undefined ? {} : { accessToken };
  if (person !== undefined) {
    if (authHeader !== undefined) {
      return err("EPSQ_PERSON and EPSQ_AUTH_HEADER both say who makes requests: set one");
    }
    // Without a secret, anyone reaching the port would act as this person.
    if (accessToken === undefined) {
      return err("EPSQ_PERSON needs EPSQ_ACCESS_TOKEN, so that only its shell can act as them");
    }
    return ok({
      identify: () => person,
      accessToken,
      summary: `desktop: every request is made by ${person}`,
    });
  }
  if (authHeader !== undefined) {
    return ok({
      identify: (headers) => headers.get(authHeader)?.trim() || undefined,
      ...token,
      summary: `people identified by the ${authHeader} header`,
    });
  }
  return ok({
    identify: () => devPerson,
    ...token,
    summary:
      devPerson === undefined
        ? "no person is identified: the API is read-only"
        : `development: every request is made by ${devPerson}`,
  });
}

/** Refuses every request that does not carry `Authorization: Bearer <token>`. */
export function requireToken(token: string): MiddlewareHandler {
  const expected = Buffer.from(`Bearer ${token}`);
  return async (c, next) => {
    const given = Buffer.from(c.req.header("authorization") ?? "");
    // Compared in constant time, so that timing does not reveal the secret.
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return c.json({ error: "This server answers only the application that started it." }, 401);
    }
    await next();
  };
}
