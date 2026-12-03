import { run } from "./bench.ts";
import { threeEngine } from "./three-engine.ts";

const canvas = document.getElementById("view");
if (!(canvas instanceof HTMLCanvasElement)) throw new Error("missing #view canvas");
await run(threeEngine(canvas));
