import { useCallback, useEffect, useRef, useState } from "react";
import { useBeginActivity } from "./activity.tsx";

/** State of one request, so every view can render loading, error and success explicitly. */
export type Resource<T> =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string; readonly retry: () => void }
  | { readonly status: "ok"; readonly data: T };

/**
 * Fetch `/api{path}` and follow its state; `null` path means "nothing to load".
 * A new `version` fetches again, e.g. after a commit changed the data; the data already shown
 * stays until the new answer arrives, so views do not collapse into a loading state.
 */
export function useResource<T>(
  path: string | null,
  activity: string,
  version: number | string = 0,
): Resource<T> | undefined {
  const begin = useBeginActivity();
  const [state, setState] = useState<Resource<T>>();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const shownPath = useRef<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` and `version` re-run the request.
  useEffect(() => {
    if (path === null) {
      setState(undefined);
      return;
    }
    const controller = new AbortController();
    const end = begin(activity);
    const refresh = shownPath.current === path;
    setState((shown) => (shown?.status === "ok" && refresh ? shown : { status: "loading" }));
    shownPath.current = path;
    void get<T>(path, controller.signal)
      .then((read) => {
        if (controller.signal.aborted) return;
        setState(
          read.ok
            ? { status: "ok", data: read.data }
            : { status: "error", message: read.message, retry },
        );
      })
      .finally(end);
    return () => {
      controller.abort();
      end();
    };
  }, [path, activity, attempt, begin, retry, version]);

  return state;
}

/**
 * Outcome of a request: the answer, or what went wrong in the server's words, with the HTTP
 * status when the server answered and the details it listed (an import's problems).
 */
export type Sent<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly message: string;
      readonly httpStatus?: number;
      readonly details: readonly string[];
    };

/** Send a write to `/api{path}` with a JSON body. Never throws. */
export function send<T>(
  method: "POST" | "PATCH" | "PUT",
  path: string,
  body: unknown = {},
  signal?: AbortSignal,
): Promise<Sent<T>> {
  const init = {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
  return request(path, withSignal(init, signal), json<T>);
}

/**
 * POST a JSON body to `/api{path}` and read its answer as it streams, one JSON value per line
 * (NDJSON), each given to `onLine` as it arrives. Never throws.
 */
export function sendForLines<T>(
  path: string,
  body: unknown,
  onLine: (line: T) => void,
  signal?: AbortSignal,
): Promise<Sent<true>> {
  const init = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
  return request(path, withSignal(init, signal), async (response) => {
    if (response.body === null) return undefined;
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return true;
      const lines = (rest + value).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) if (line.trim() !== "") onLine(JSON.parse(line) as T);
    }
  });
}

/** Send a form (files and their description) to `/api{path}`. Never throws. */
export function sendForm<T>(path: string, body: FormData): Promise<Sent<T>> {
  return request(path, { method: "POST", body }, json<T>);
}

/**
 * Read `/api{path}` once, for an action rather than a view (a tool reading what it works on);
 * views follow a read with `useResource`. Never throws.
 */
export function get<T>(path: string, signal?: AbortSignal): Promise<Sent<T>> {
  return request(path, withSignal({}, signal), json<T>);
}

/** Read `/api{path}` once as bytes (meshes, images), as `get` reads JSON. Never throws. */
export function getBytes(path: string, signal?: AbortSignal): Promise<Sent<ArrayBuffer>> {
  return request(path, withSignal({}, signal), (response) => response.arrayBuffer());
}

const withSignal = (init: RequestInit, signal: AbortSignal | undefined): RequestInit =>
  signal === undefined ? init : { ...init, signal };

const isJson = (response: Response) =>
  response.headers.get("content-type")?.includes("application/json") === true;

/** The answer as JSON, or undefined when the server did not answer JSON. */
async function json<T>(response: Response): Promise<T | undefined> {
  return isJson(response) ? ((await response.json()) as T) : undefined;
}

async function request<T>(
  path: string,
  init: RequestInit,
  read: (response: Response) => Promise<T | undefined>,
): Promise<Sent<T>> {
  try {
    const response = await fetch(`/api${path}`, init);
    if (response.ok) {
      const data = await read(response);
      if (data !== undefined) return { ok: true, data };
    }
    const answer: unknown =
      !response.ok && isJson(response) ? await response.json().catch(() => undefined) : undefined;
    return {
      ok: false,
      message: errorText(answer) ?? `the EPSq server is not answering (HTTP ${response.status}).`,
      httpStatus: response.status,
      details: detailsOf(answer),
    };
  } catch (error: unknown) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      details: [],
    };
  }
}

function detailsOf(answer: unknown): readonly string[] {
  return typeof answer === "object" &&
    answer !== null &&
    "details" in answer &&
    Array.isArray(answer.details)
    ? answer.details.filter((d): d is string => typeof d === "string")
    : [];
}

export function errorText(body: unknown): string | undefined {
  if (typeof body === "object" && body !== null && "error" in body) {
    return typeof body.error === "string" ? body.error : undefined;
  }
  return undefined;
}
