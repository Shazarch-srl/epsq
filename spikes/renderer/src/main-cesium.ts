import "cesium/Build/Cesium/Widgets/widgets.css";
import { run } from "./bench.ts";
import { cesiumEngine } from "./cesium-engine.ts";

const container = document.getElementById("view");
if (container === null) throw new Error("missing #view element");
await run(cesiumEngine(container));
