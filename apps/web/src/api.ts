import { useCallback, useEffect, useState } from "react";

/** State of one request, so every view can render loading, error and success explicitly. */
export type Resource<T> =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string; readonly retry: () => void }
  | { readonly status: "ok"; readonly data: T };

/** Fetch `/api{path}` and follow its state; `null` path means "nothing to load". */
export function useResource<T>(path: string | null): Resource<T> | undefined {
  const [state, setState] = useState<Resource<T>>();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs the request on retry.
  useEffect(() => {
    if (path === null) {
      setState(undefined);
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading" });
    fetch(`/api${path}`, { signal: controller.signal })
      .then(async (response) => {
        const isJson = response.headers.get("content-type")?.includes("application/json");
        const body: unknown = isJson ? await response.json() : undefined;
        if (!response.ok || !isJson) {
          throw new Error(
            errorText(body) ?? `the Groma server is not answering (HTTP ${response.status}).`,
          );
        }
        setState({ status: "ok", data: body as T });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : String(error);
        setState({ status: "error", message, retry });
      });
    return () => controller.abort();
  }, [path, attempt, retry]);

  return state;
}

function errorText(body: unknown): string | undefined {
  if (typeof body === "object" && body !== null && "error" in body) {
    return typeof body.error === "string" ? body.error : undefined;
  }
  return undefined;
}
