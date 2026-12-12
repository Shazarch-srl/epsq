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
  /** A page or module of the editor's sources, from Vite in development. */
  | { readonly source: string }
  /** Nothing: why, for the answer. */
  | { readonly refused: string };

/** Where the editor's pages come from: its build's folder or, in development, Vite's origin. */
export type Web = { readonly build: string } | { readonly dev: string };

/** The project open in the shell, where its server listens and the secret it answers. */
export interface OpenServer {
  readonly id: string;
  readonly origin: string;
  readonly token: string;
}

/**
 * Routes a request: `/api/…` to the open project's server without the prefix, as Vite's proxy
 * does, when it comes from that project's origin; any other path to the editor's pages.
 */
export function routeOf(url: URL, web: Web, open: OpenServer | undefined): Route {
  const start = url.host === new URL(START_ORIGIN).host;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    if (start || open?.id !== url.host) return { refused: "This project is not open." };
    const forwarded = `${url.pathname.slice("/api".length) || "/"}${url.search}`;
    return { api: `${open.origin}${forwarded}`, token: open.token };
  }
  const page = start ? "start.html" : "index.html";
  return "dev" in web ? sourceOf(url, web.dev, page) : fileOf(url, web.build, page);
}

/** A file of the build; the origin's `page` for a path without an extension. */
function fileOf(url: URL, build: string, page: string): Route {
  const path = decodeURIComponent(url.pathname);
  const file = join(build, extname(path) === "" ? page : path);
  // `..` in a path must not reach files beside the build.
  const inside = relative(build, file);
  if (inside.startsWith(`..${sep}`) || inside === "..") return { refused: "Not found." };
  return { file };
}

/** The same path on Vite, whose modules may have no extension; the origin's `page` at its root. */
function sourceOf(url: URL, dev: string, page: string): Route {
  return { source: `${dev}${url.pathname === "/" ? `/${page}` : url.pathname}${url.search}` };
}
