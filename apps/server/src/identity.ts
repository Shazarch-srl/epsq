/**
 * Who makes each request, from the server's settings: the workstation's person on the desktop
 * (ADR-0031, ADR-0034), or a fixed person in development.
 */
import { timingSafeEqual } from "node:crypto";
import { err, ok, type Result } from "@epsq/core";
import type { MiddlewareHandler } from "hono";

/** The settings that name people (EPSQ_PERSON, EPSQ_ACCESS_TOKEN, EPSQ_DEV_PERSON). */
export interface IdentitySettings {
  /** The person every request is made by on the desktop; needs `accessToken`. */
  readonly person?: string;
  /** The secret every request must carry: only the shell that started the server has it. */
  readonly accessToken?: string;
  /** The person every request is made by in development. */
  readonly devPerson?: string;
}

/** Who the server works for. */
export interface Identity {
  /** The person making every request; undefined when nobody is named. */
  readonly person?: string;
  /** The secret every request must carry, when there is one. */
  readonly accessToken?: string;
  /** Who makes the requests, for the log. */
  readonly summary: string;
}

/** The identity the settings describe, or why the server cannot start with them. */
export function identityFrom(settings: IdentitySettings): Result<Identity, string> {
  const { person, accessToken, devPerson } = settings;
  const token = accessToken === undefined ? {} : { accessToken };
  if (person !== undefined) {
    // Without a secret, anyone reaching the port would act as this person.
    if (accessToken === undefined) {
      return err("EPSQ_PERSON needs EPSQ_ACCESS_TOKEN, so that only its shell can act as them");
    }
    return ok({
      person,
      accessToken,
      summary: `desktop: every request is made by ${person}`,
    });
  }
  return ok({
    ...(devPerson === undefined ? {} : { person: devPerson }),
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
