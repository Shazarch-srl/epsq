/**
 * Gathers what the installers carry into `stage/` (ADR-0032): the shell, the server and its
 * checks bundled with their dependencies in `lib/`, the built editor in `web/`, the
 * files `@epsq/db` reads beside its code, `citydb/` and `migrations/`, and the Berlin Mitte
 * example in `example/` (ADR-0033). Run it after `pnpm --filter @epsq/web build`;
 * `pnpm --filter @epsq/desktop dist` does both.
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "rolldown";
import { stageExample } from "./example.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const stage = at("../stage/");

await rm(stage, { recursive: true, force: true });
await build({
  input: {
    main: at("../src/main.ts"),
    server: at("../../server/src/main.ts"),
    "check-connection": at("../../server/scripts/check-connection.ts"),
    "check-model": at("../../server/scripts/check-model.ts"),
  },
  platform: "node",
  // Electron gives the shell its API; pg's optional native binding is not shipped.
  external: ["electron", "pg-native"],
  output: {
    dir: `${stage}lib`,
    format: "esm",
    entryFileNames: "[name].mjs",
    chunkFileNames: "[name]-[hash].mjs",
  },
});
await cp(at("../src/preload.cjs"), `${stage}lib/preload.cjs`);
// `@epsq/db` reads these relative to its code, which now sits in lib/.
await cp(at("../../../packages/db/citydb/"), `${stage}citydb`, { recursive: true });
await cp(at("../../../packages/db/migrations/"), `${stage}migrations`, { recursive: true });
await cp(at("../../web/dist/"), `${stage}web`, { recursive: true });
const example = await stageExample(`${stage}example/`);
if (!example.ok) throw new Error(example.error);

const shell = JSON.parse(await readFile(at("../package.json"), "utf8")) as {
  readonly productName: string;
  readonly version: string;
  readonly license: string;
};
await mkdir(stage, { recursive: true });
await writeFile(
  `${stage}package.json`,
  `${JSON.stringify(
    {
      name: "epsq-desktop",
      productName: shell.productName,
      version: shell.version,
      license: shell.license,
      description: "EPSq, an editor for CityGML 3.0 city models in 3DCityDB",
      author: "EPSq contributors",
      type: "module",
      main: "lib/main.mjs",
    },
    null,
    2,
  )}\n`,
);
