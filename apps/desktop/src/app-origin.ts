/**
 * The shell's origins (ADR-0030): `epsq://start` for the start screen, and `epsq://<id>` for
 * the editor on each project. Each serves the editor's build and, for the project open, its API
 * forwarded to the server. A project's origin is the same at every launch, whatever port its
 * server takes, so the editor's saved view of that project (camera, open change set, layers)
 * stays with it and apart from other projects'.
 */
import { extname, join, relative, sep } from "node:path";

/** The start screen's origin. */
export const START_ORIGIN = "epsq://start";

/** The origin of the editor on a project. */
export const projectOrigin = (id: string) => `epsq://${id}`;

/** Where a request to one of the shell's origins goes. */
export type Route =
  /** The server's API: the full URL to ask, and the secret to ask it with. */
  | { readonly api: string; readonly token: string }
  /** A file of the editor's build. */
  | { readonly file: string }
  /** Nothing: why, for the answer. */
  | { readonly refused: string };

/** The project open in the shell, where its server listens and the secret it answers. */
export interface OpenServer {
  readonly id: string;
  readonly origin: string;
  readonly token: string;
}

/**
 * Routes a request: `/api/…` to the open project's server without the prefix, as the stack's
 * proxy does, when it comes from that project's origin; any other path to a file of `webDir`,
 * the origin's page (the start screen or the editor) for a path without an extension.
 */
export function routeOf(url: URL, webDir: string, open: OpenServer | undefined): Route {
  const start = url.host === new URL(START_ORIGIN).host;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    if (start || open?.id !== url.host) return { refused: "This project is not open." };
    const forwarded = `${url.pathname.slice("/api".length) || "/"}${url.search}`;
    return { api: `${open.origin}${forwarded}`, token: open.token };
  }
  const path = decodeURIComponent(url.pathname);
  const page = start ? "start.html" : "index.html";
  const file = join(webDir, extname(path) === "" ? page : path);
  // `..` in a path must not reach files beside the build.
  const inside = relative(webDir, file);
  if (inside.startsWith(`..${sep}`) || inside === "..") return { refused: "Not found." };
  return { file };
}
