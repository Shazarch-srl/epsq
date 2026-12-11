/**
 * The editor's origin in the shell, `epsq://app` (ADR-0030): its build's files, and the API
 * forwarded to the server. The origin stays the same at every launch, whatever port the server
 * takes, so the editor's saved view preferences stay with it.
 */
import { extname, join, relative, sep } from "node:path";

/** The scheme and host the editor is loaded from. */
export const APP_ORIGIN = "epsq://app";

/** Where a request to the editor's origin goes. */
export type Route =
  /** The server's API: the full URL to ask. */
  | { readonly api: string }
  /** A file of the editor's build. */
  | { readonly file: string }
  /** A path outside the build, refused. */
  | { readonly refused: string };

/**
 * Routes a request to `epsq://app`: `/api/…` to the server at `serverOrigin` without the prefix,
 * as the stack's proxy does; any other path to a file of `webDir`, the editor's page for a path
 * without an extension.
 */
export function routeOf(url: URL, serverOrigin: string, webDir: string): Route {
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return { api: `${serverOrigin}${url.pathname.slice("/api".length) || "/"}${url.search}` };
  }
  const path = decodeURIComponent(url.pathname);
  const file = join(webDir, extname(path) === "" ? "index.html" : path);
  // `..` in a path must not reach files beside the build.
  const inside = relative(webDir, file);
  if (inside.startsWith(`..${sep}`) || inside === "..") return { refused: path };
  return { file };
}
