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
  version = 0,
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
    fetch(`/api${path}`, { signal: controller.signal })
      .then(async (response) => {
        const isJson = response.headers.get("content-type")?.includes("application/json");
        const body: unknown = isJson ? await response.json() : undefined;
        if (!response.ok || !isJson) {
          throw new Error(
            errorText(body) ?? `the EPSq server is not answering (HTTP ${response.status}).`,
          );
        }
        if (!controller.signal.aborted) setState({ status: "ok", data: body as T });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : String(error);
        setState({ status: "error", message, retry });
      })
      .finally(end);
    return () => {
      controller.abort();
      end();
    };
  }, [path, activity, attempt, begin, retry, version]);

  return state;
}

/** Outcome of a write: the answer, or a message saying what went wrong. */
export type Sent<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly message: string };

/** Send a write to `/api{path}` with a JSON body. Never throws. */
export function send<T>(
  method: "POST" | "PATCH" | "PUT",
  path: string,
  body: unknown = {},
  signal?: AbortSignal,
): Promise<Sent<T>> {
  return request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    ...(signal === undefined ? {} : { signal }),
  });
}

/**
 * Read `/api{path}` once, for an action rather than a view (a tool reading what it works on);
 * views follow a read with `useResource`. Never throws.
 */
export function get<T>(path: string, signal?: AbortSignal): Promise<Sent<T>> {
  return request(path, signal === undefined ? {} : { signal });
}

async function request<T>(path: string, init: RequestInit): Promise<Sent<T>> {
  try {
    const response = await fetch(`/api${path}`, init);
    const isJson = response.headers.get("content-type")?.includes("application/json");
    const answer: unknown = isJson ? await response.json() : undefined;
    if (response.ok && isJson) return { ok: true, data: answer as T };
    return {
      ok: false,
      message: errorText(answer) ?? `the EPSq server is not answering (HTTP ${response.status}).`,
    };
  } catch (error: unknown) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export function errorText(body: unknown): string | undefined {
  if (typeof body === "object" && body !== null && "error" in body) {
    return typeof body.error === "string" ? body.error : undefined;
  }
  return undefined;
}
