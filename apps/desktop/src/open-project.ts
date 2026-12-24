/**
 * The project open in the shell: one at a time (ADR-0030). Opening another starts its server
 * first and stops the previous one only once the new one listens, so a project that will not
 * open leaves the open one as it was.
 */
import { randomBytes } from "node:crypto";
import type { Outcome } from "../../web/src/desktop-types.ts";
import type { OpenServer } from "./app-origin.ts";
import { exampleEnv } from "./example.ts";
import type { LocalInstance } from "./local-instance.ts";
import type { ProjectStore } from "./project-store.ts";
import { markOpened, projectEnv, type SavedProject } from "./projects.ts";
import { type RunningServer, startServer } from "./server-process.ts";

/** The open project, its server and the secret its requests carry. */
export interface OpenProject {
  readonly project: SavedProject;
  readonly server: RunningServer;
  readonly token: string;
}

/** Opens projects for the shell; `opened` is told of each one that opens. */
export function projectOpener(deps: {
  /** The server's entry point. */
  readonly entry: string;
  readonly store: ProjectStore;
  /** The local server, once it is set up. */
  readonly instance: () => Promise<Pick<LocalInstance, "address" | "answers"> | undefined>;
  /** The folder of the example this build ships, if it does (ADR-0033). */
  readonly example?: string;
  /** The person's settings every server gets, as variables: the language model. */
  readonly settings: () => Promise<Readonly<Record<string, string>>>;
  readonly now: () => Date;
  readonly opened: (open: OpenProject) => void;
}) {
  let current: OpenProject | undefined;

  /** Gives the open project's server, if any, the person's settings as they are now. */
  const configure = async (): Promise<void> => {
    const settings = await deps.settings();
    current?.server.configure(settings);
  };

  return {
    current: () => current,
    configure,
    /** Where the open project's server listens and its secret, for its origin's API. */
    server: (): OpenServer | undefined =>
      current && { id: current.project.id, origin: current.server.origin, token: current.token },
    /** Opens a project in the editor; the one open stays open if this fails. */
    async open(project: SavedProject): Promise<Outcome> {
      const password = await deps.store.password(project.id);
      if (!password.ok) {
        return { ok: false, error: `${project.name} cannot open: ${password.error}.` };
      }
      const instance = await deps.instance();
      const env = projectEnv(project, password.value, instance?.address);
      if (!env.ok) return { ok: false, error: `${project.name} cannot open: ${env.error}.` };
      if (project.kind === "local" && instance !== undefined) {
        const answers = await instance.answers();
        if (!answers.ok) {
          return { ok: false, error: `${project.name} cannot open: ${answers.error}` };
        }
      }
      // A new secret for each server: one never answers what was meant for another.
      const token = randomBytes(32).toString("base64url");
      let server: RunningServer;
      try {
        server = await startServer({
          entry: deps.entry,
          env: {
            ...env.value,
            ...exampleEnv(project, deps.example),
            EPSQ_PERSON: project.person,
            EPSQ_ACCESS_TOKEN: token,
          },
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return { ok: false, error: `${project.name} did not open: ${reason}` };
      }
      const previous = current;
      current = { project, server, token };
      previous?.server.stop();
      await configure();
      const saved = await deps.store.projects();
      // A list that cannot be read keeps its order: the start screen says why it cannot.
      if (saved.ok) await deps.store.saveProjects(markOpened(saved.value, project.id, deps.now()));
      deps.opened(current);
      return { ok: true };
    },
    stop() {
      current?.server.stop();
      current = undefined;
    },
  };
}

export type ProjectOpener = ReturnType<typeof projectOpener>;
