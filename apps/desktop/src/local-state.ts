/** Whether local projects can be made now, read from what the guided setup kept (ADR-0030). */
import { type LocalInstance, localInstance } from "./local-instance.ts";
import type { ProjectStore } from "./project-store.ts";

/** Local projects can be made on the kept local server, or need the setup first, or cannot. */
export type LocalState =
  | { readonly state: "ready"; readonly instance: LocalInstance }
  | { readonly state: "setup" }
  | { readonly state: "unavailable"; readonly reason: string };

/** The local server the guided setup kept, with this build's 3DCityDB scripts in `scripts`. */
export async function localState(deps: {
  readonly store: Pick<ProjectStore, "localServer">;
  readonly scripts: string;
}): Promise<LocalState> {
  const kept = await deps.store.localServer();
  if (!kept.ok) return { state: "unavailable", reason: kept.error };
  if (kept.value === undefined) return { state: "setup" };
  return {
    state: "ready",
    instance: localInstance({ ...kept.value, scripts: deps.scripts }),
  };
}
