import { randomUUID } from "node:crypto";
import type { Result } from "@epsq/core";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { routeAssistant } from "./agent/assistant-route.ts";
import { routeMcp } from "./agent/mcp.ts";
import { assistantTools } from "./agent/registry.ts";
import type { CaseInfo, CaseStep } from "./case.ts";
import type { Editing } from "./editing.ts";
import { routeEditing } from "./editing-routes.ts";
import { requireToken } from "./identity.ts";
import { routeImports } from "./import-routes.ts";
import { type MapLayerStore, routeMapLayers } from "./map-layers.ts";
import type { ChatProvider } from "./model-providers.ts";
import { type ReadStore, routeFeatures, routeRegistry } from "./reads.ts";
import { routeTerrains, type TerrainStore } from "./terrains.ts";
import { routeTextures, type TextureStore } from "./textures.ts";

/** HTTP API. Handlers stay thin: parse, delegate, respond. */
export function createApp(deps: {
  readonly version: string;
  readonly store?: ReadStore;
  /** Directory of a 3D Tiles tileset shown as context (ADR-0009); served under /tiles. */
  readonly tilesDir?: string;
  readonly editing?: Editing;
  /** The person every request is made by (ADR-0031); without one the API is read-only. */
  readonly person?: string;
  /** The secret every request must carry, when only the starting shell may call (ADR-0030). */
  readonly accessToken?: string;
  /** Unique suffixes for objectids the MCP tools make; random unless a test fixes them. */
  readonly newId?: () => string;
  /** The model behind the editor's command bar now, or why its settings name none. */
  readonly assistant?: () => Result<ChatProvider, string> | undefined;
  /** Why the database may not be written (`probeAccess`); absent when it may. */
  readonly readOnly?: string;
  /** The onboarding case installed with the database (`EPSQ_CASE`), if any. */
  readonly installedCase?: CaseInfo & {
    readonly steps: () => Promise<CaseStep[]>;
    /** The folder of the case's `guide` page and the files it links; served under /case/guide. */
    readonly guideDir?: string;
  };
  /** Terrain reference layers (ADR-0021). */
  readonly terrains?: TerrainStore;
  /** Map layers, facade images and heights side by side (ADR-0022). */
  readonly mapLayers?: MapLayerStore;
  /** Textures of the model, for the 3D view (ADR-0025). */
  readonly textures?: TextureStore;
}) {
  const app = new Hono();
  if (deps.accessToken !== undefined) app.use("*", requireToken(deps.accessToken));
  app.get("/health", (c) =>
    c.json({ status: "ok", version: deps.version, database: deps.store !== undefined }),
  );
  // Null where no case is installed: the editor then names none.
  app.get("/case", async (c) => {
    const installed = deps.installedCase;
    if (installed === undefined) return c.json(null);
    const { steps, guideDir: _, ...info } = installed;
    return c.json({ ...info, steps: await steps() });
  });
  const guideDir = deps.installedCase?.guideDir;
  if (guideDir !== undefined) {
    const rewriteRequestPath = (path: string) => path.replace(/^\/case\/guide/, "");
    app.use("/case/guide/*", serveStatic({ root: guideDir, rewriteRequestPath }));
  }

  const tilesDir = deps.tilesDir;
  if (tilesDir !== undefined) {
    app.use(
      "/tiles/*",
      serveStatic({ root: tilesDir, rewriteRequestPath: (path) => path.replace(/^\/tiles/, "") }),
    );
  }
  app.get("/tiles/*", (c) =>
    c.json(
      {
        error:
          tilesDir === undefined
            ? "No context tiles are configured (EPSQ_TILES_DIR)."
            : "Tile not found.",
      },
      404,
    ),
  );

  const guard = { person: deps.person, readOnly: deps.readOnly };
  if (deps.editing !== undefined) routeEditing(app, deps.editing, guard);
  if (deps.terrains !== undefined) routeTerrains(app, deps.terrains, guard);
  if (deps.mapLayers !== undefined) routeMapLayers(app, deps.mapLayers, guard);
  if (deps.textures !== undefined) routeTextures(app, deps.textures);
  // Imports and the command bar write: not offered on a read-only database.
  const writable = deps.readOnly === undefined;
  const editing = writable ? deps.editing : undefined;

  const store = deps.store;
  if (store === undefined) return app;

  const newId = deps.newId ?? randomUUID;
  if (editing !== undefined) routeImports(app, { store, editing, guard, newId });
  const mcp = {
    version: deps.version,
    store,
    ...(deps.editing === undefined ? {} : { editing: deps.editing }),
    ...(deps.mapLayers === undefined ? {} : { facades: deps.mapLayers }),
    writable,
    person: deps.person,
    newId,
  };
  routeMcp(app, mcp);
  // The editor's assistant (ADR-0014, ADR-0036).
  routeAssistant(app, {
    model: () => (editing === undefined ? undefined : deps.assistant?.()),
    tools: assistantTools(mcp),
    guard,
  });
  routeRegistry(app, store);
  routeFeatures(app, store);
  return app;
}
