/**
 * What the start screen sends the bridge, checked: the page is not trusted with the shell's
 * powers, so every value is read from `unknown` and refused, in words for the person, when it
 * is not what the action needs.
 */
import { err, ok, type Result } from "@epsq/core";
import type { ConnectionInput, LocalServerInput } from "../../web/src/desktop-types.ts";

/** A connection as the page sent it, or what is missing. */
export function connectionInputOf(input: unknown): Result<ConnectionInput, string> {
  const fields = record(input);
  const port = fields.port;
  const connection = {
    name: text(fields.name),
    host: text(fields.host),
    port: typeof port === "number" ? port : Number.NaN,
    database: text(fields.database),
    user: text(fields.user),
    password: typeof fields.password === "string" ? fields.password : "",
    person: text(fields.person),
  };
  const missing: string[] = (
    [
      ["a name", connection.name],
      ["a host", connection.host],
      ["a database", connection.database],
      ["a user", connection.user],
      ["the name used for approvals", connection.person],
    ] as const
  )
    .filter(([, value]) => value === "")
    .map(([what]) => what);
  if (!validPort(connection.port)) missing.push("a port from 1 to 65535");
  return missing.length === 0 ? ok(connection) : err(`The connection needs ${missing.join(", ")}.`);
}

/** Where to look for the local server, as the page sent it, or what is wrong with it. */
export function localServerInputOf(input: unknown): Result<LocalServerInput, string> {
  const fields = record(input);
  const { port, user, password } = fields;
  if (!validPort(port)) return err("The port must be a number from 1 to 65535.");
  const named = text(user);
  return ok({
    port,
    ...(named === "" ? {} : { user: named }),
    ...(typeof password === "string" && password !== "" ? { password } : {}),
  });
}

/** A new local project's name and approver, or what is missing. */
export function projectNamesOf(
  input: unknown,
): Result<{ readonly name: string; readonly person: string }, string> {
  const fields = record(input);
  const name = text(fields.name);
  const person = text(fields.person);
  return name === "" || person === ""
    ? err("A project needs a name and the name used for approvals.")
    : ok({ name, person });
}

/** The id the page names a saved project by, or why it is not one. */
export function projectIdOf(input: unknown): Result<string, string> {
  const id = text(input);
  return id === "" ? err("No project was named.") : ok(id);
}

/** The backup file a restore reads, as the page sent it back from the open dialog. */
export function backupFileOf(input: unknown): Result<string, string> {
  const file = text(record(input).file);
  return file === "" ? err("Choose the backup to restore.") : ok(file);
}

const validPort = (port: unknown): port is number =>
  typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65535;

/** The fields of what the page sent, or none. */
export const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
/** A text field, trimmed, or empty when it is not text. */
export const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
