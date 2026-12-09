import * as THREE from "three";
import type { ViewportColors } from "./viewport.ts";

/** The viewport's colours as three.js colours, by the role they play. */
export type Palette = ReturnType<typeof parsePalette>;

/** Parse the colours the caller read from design tokens. */
export function parsePalette(colors: ViewportColors) {
  return {
    background: new THREE.Color(colors.background),
    ground: new THREE.Color(colors.ground),
    groundLight: new THREE.Color(colors.groundLight),
    sunlight: new THREE.Color(colors.sunlight),
    surface: new THREE.Color(colors.surface),
    roof: new THREE.Color(colors.roof),
    opening: new THREE.Color(colors.opening),
    edge: new THREE.Color(colors.edge),
    grid: new THREE.Color(colors.grid),
    hover: new THREE.Color(colors.hover),
    hoverSelected: new THREE.Color(colors.hoverSelected),
    selection: new THREE.Color(colors.selection),
    terrain: new THREE.Color(colors.terrain),
    error: new THREE.Color(colors.error),
    warning: new THREE.Color(colors.warning),
    info: new THREE.Color(colors.info),
    draft: new THREE.Color(colors.draft),
    snapTarget: new THREE.Color(colors.snapTarget),
    before: new THREE.Color(colors.before),
    reference: new THREE.Color(colors.reference),
  };
}
