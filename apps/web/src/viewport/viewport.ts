import type { MeshBatch, Vec3 } from "@groma/geometry";

/** Colours the viewport draws with, read from design tokens by the caller. */
export interface ViewportColors {
  readonly background: string;
  readonly surface: string;
  readonly selection: string;
}

export interface ViewportCallbacks {
  /** The FEATURE id under a click, or undefined for empty space. */
  readonly onPick: (featureId: number | undefined) => void;
  /** The camera stopped moving; `target` is the Earth-centred point it looks at. */
  readonly onMoveEnd: (target: Vec3) => void;
}

/**
 * Engine-neutral 3D view (ADR-0009): editable features as meshes, optional 3D Tiles context.
 * No engine type crosses this interface.
 */
export interface Viewport {
  /** Replace the editable features. The camera stays where it is in the world. */
  showFeatures(batch: MeshBatch): void;
  /** Show a tileset as context. Features shown as editable are hidden in it. */
  showContext(tilesetUrl: string): void;
  /** Highlight one feature, or none. */
  select(featureId: number | undefined): void;
  /** Point the camera at a shown feature; false when it is not shown. */
  frame(featureId: number): boolean;
  setColors(colors: ViewportColors): void;
  dispose(): void;
}
