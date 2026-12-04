import type { MeshBatch, Vec3 } from "@gromatica/geometry";

/** Colours the viewport draws with, read from design tokens by the caller. */
export interface ViewportColors {
  /** Sky; the horizon fades into it. */
  readonly background: string;
  readonly ground: string;
  /** Walls and other faces that do not point up. */
  readonly surface: string;
  /** Faces that point up, whatever their class. */
  readonly roof: string;
  /** Edges and the ground grid. */
  readonly edge: string;
  readonly hover: string;
  readonly selection: string;
  /** Finding severities, as in the panels. */
  readonly error: string;
  readonly warning: string;
  readonly info: string;
  /** Features not in the database yet: being drawn or created in the open change set. */
  readonly draft: string;
}

/** What a click in the view does: select a feature, or put down a footprint corner. */
export type Tool = "select" | "draw";

export type MarkSeverity = "error" | "warning" | "info";

export interface ViewportCallbacks {
  /** The FEATURE id under a click, or undefined for empty space. */
  readonly onPick: (featureId: number | undefined) => void;
  /** The camera stopped moving; `target` is the Earth-centred point it looks at. */
  readonly onMoveEnd: (target: Vec3) => void;
  /** The camera turned: radians clockwise from north, 0 when it looks north. */
  readonly onHeading: (heading: number) => void;
  /** With the draw tool: a corner was put down, on the ground, snapped (Earth-centred). */
  readonly onDrawPoint: (point: Vec3) => void;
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
  /** Colour features with open findings by their worst severity, by objectid. */
  mark(marks: ReadonlyMap<string, MarkSeverity>): void;
  /** Leave out the features of these classes (layers turned off); empty shows all. */
  hideClasses(classes: ReadonlySet<string>): void;
  /** Point the camera at everything shown. */
  frameAll(): void;
  /** Turn the camera to look north, keeping its distance and pitch. */
  faceNorth(): void;
  setTool(tool: Tool): void;
  /** The footprint being drawn (Earth-centred corners), as a line; empty hides it. */
  showSketch(points: readonly Vec3[]): void;
  /** Features not in the database yet, drawn apart and never picked; undefined hides them. */
  showDrafts(batch: MeshBatch | undefined): void;
  /** Point the camera at a shown draft; false when it is not shown. */
  frameDraft(objectid: string): boolean;
  setColors(colors: ViewportColors): void;
  dispose(): void;
}
