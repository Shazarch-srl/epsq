/**
 * Gathers the Berlin Mitte example for a run from the repository, as scripts/bundle.ts does for
 * the installers. Its rows take Docker to build and are not committed, so a checkout may lack
 * them: the app runs all the same, and this says why its start screen has no example.
 */
import { fileURLToPath } from "node:url";
import { stageExample } from "./example.ts";

const staged = await stageExample(fileURLToPath(new URL("../stage/example/", import.meta.url)));
if (!staged.ok) console.warn(`The Berlin Mitte example was not prepared: ${staged.error}`);
