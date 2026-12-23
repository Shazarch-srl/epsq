import type { MeshBatch, Ray, Vec3 } from "@epsq/geometry";
import type { ContactSide, PartContactPoint } from "../part-contact.ts";
import type { Handle, HandleChange } from "./handles.ts";

/** A part side and its positions in the renderer's world coordinates. */
export interface PartSideTarget {
  readonly side: ContactSide;
  readonly ends: readonly [Vec3, Vec3];
}

/** The choices needed when sides at different heights share the same screen location. */
export interface PartSideChoices {
  readonly options: readonly ContactSide[];
  readonly x: number;
  readonly y: number;
}

export type PartSideDrawing =
  | { readonly state: "loading" }
  | {
      readonly state: "ready";
      readonly targets: readonly PartSideTarget[];
      readonly first?: PartContactPoint;
    };

/** Colours the viewport draws with, read from design tokens by the caller. */
export interface ViewportColors {
  /** Sky; the horizon fades into it. */
  readonly background: string;
  readonly ground: string;
  /** Diffuse light from below, independent of the visible ground. */
  readonly groundLight: string;
  /** Direct light in Shaded. */
  readonly sunlight: string;
  /** Terrain reference layers (ADR-0021), shaded under the model. */
  readonly terrain: string;
  /** Walls and other faces that do not point up. */
  readonly surface: string;
  /** Faces that point up, whatever their class. */
  readonly roof: string;
  /** Windows and doors, whichever way they face (ADR-0024). */
  readonly opening: string;
  /** Edges between model surfaces. */
  readonly edge: string;
  readonly grid: string;
  readonly hover: string;
  /** What the pointer is on inside the selection or out of sight, apart from the selection. */
  readonly hoverSelected: string;
  readonly selection: string;
  /** Finding severities, as in the panels. */
  readonly error: string;
  readonly warning: string;
  readonly info: string;
  /** Features not in the database yet: being drawn or created in the open change set. */
  readonly draft: string;
  /** Existing corners and edges projected onto the drawing plane. */
  readonly snapTarget: string;
  /** A shape as it was before a change, outlined over the proposal (roadmap R4). */
  readonly before: string;
  /** Vector map layers' lines and points (ADR-0022). */
  readonly reference: string;
}

/**
 * What a click in the view does: select a feature, put down a footprint corner, give a point
 * on what is shown (snapped to a corner near it), or nothing while a tool under way waits for
 * its next step elsewhere, so a stray click never changes the selection under it.
 */
export type Tool = "select" | "draw" | "point" | "hold";

/** What dragging does: turn the view (navigate) or draw a selection box (select). */
export type PointerMode = "navigate" | "select";

/** Preferences for how the scene is drawn. */
export interface ViewAppearance {
  readonly rendering: "shaded" | "fast";
  readonly grid: boolean;
  readonly edges: boolean;
}

/** A shown feature of the model, as the view knows it. */
export interface PickedFeature {
  /** FEATURE row id. */
  readonly id: number;
  readonly objectid: string;
  readonly className: string;
}

export type MarkSeverity = "error" | "warning" | "info";

/** The line of sight under the pointer, Earth-centred, and how far (m) snapping reaches per metre along it. */
export interface PointerRay extends Ray {
  readonly snap: number;
}

/** Where the guides currently lie in the view. */
export type GuideCoverage = "terrain" | "mixed" | "plane";

export interface ViewportCallbacks {
  /** The feature under a click, or undefined for empty space; `add` when Shift was held. */
  readonly onPick: (feature: PickedFeature | undefined, add: boolean) => void;
  /** The features a selection box took in; `add` when Shift was held. */
  readonly onBoxSelect: (features: readonly PickedFeature[], add: boolean) => void;
  /** The feature under the resting pointer and where it is on the canvas (CSS px). */
  readonly onHover: (
    feature: PickedFeature | undefined,
    at: { readonly x: number; readonly y: number },
  ) => void;
  /** A draft (a feature created in the open change set) under a click, by objectid. */
  readonly onPickDraft: (objectid: string) => void;
  /**
   * The camera stopped moving; `target` is the Earth-centred point it looks at and `reach`
   * how far from it the view shows, in metres (the camera's distance from it).
   */
  readonly onMoveEnd: (target: Vec3, reach: number) => void;
  /** The camera turned: radians clockwise from north, 0 when it looks north. */
  readonly onHeading: (heading: number) => void;
  /** Context tiles are loading or have settled. */
  readonly onContextLoading?: (loading: boolean) => void;
  /** The pointer hit, or the proposed vertex when drawing (Earth-centred). */
  readonly onPointer: (point: Vec3 | undefined, drawing?: boolean) => void;
  /** The fixed drawing-plane reference, Earth-centred, until the drawing ends or is reset. */
  readonly onDrawingPlane?: (point: Vec3 | undefined, elevation?: number) => void;
  readonly onGuideCoverage?: (coverage: GuideCoverage | undefined) => void;
  /** With the draw tool: a corner was put down, on the ground, snapped (Earth-centred). */
  readonly onDrawPoint: (point: Vec3, contact?: PartContactPoint) => void;
  readonly onPartSideChoices?: (choices: PartSideChoices | undefined) => void;
  /** The candidate base edge's owner and elevation, or a prompt to choose one. */
  readonly onPartSideLabel?: (label: string | undefined) => void;
  /**
   * With the point tool: the point clicked, snapped to a corner near it (Earth-centred) or
   * undefined off everything shown, and the line of sight there.
   */
  readonly onPointPick?: (point: Vec3 | undefined, ray: PointerRay) => void;
  /** A click the tool has no use for: with the hold tool, or the point tool with no line of sight. */
  readonly onIdleClick?: () => void;
  /** With the point tool: the line of sight under the pointer, each frame it moves; undefined when it leaves. */
  readonly onPointerRay?: (ray: PointerRay | undefined) => void;
  /**
   * A right click on a feature, or a draft, with the select tool: what to select for the
   * context menu, and where it was asked for (client px).
   */
  readonly onContextMenu?: (
    picked: { readonly feature: PickedFeature } | { readonly draft: string },
    at: { readonly x: number; readonly y: number },
  ) => void;
  /** A handle dragged, moved with the arrow keys or opened, by its id. */
  readonly onHandle?: (id: string, change: HandleChange) => void;
  /** A vector map layer's feature under a click where no feature of the model is. */
  readonly onPickMapFeature?: (layer: string, index: number) => void;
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
  /** Highlight a group of features by objectid, wherever they are shown; empty for none. */
  selectGroup(objectids: ReadonlySet<string>): void;
  /** Point the camera at the shown features of a group; false when none is shown. */
  frameGroup(objectids: ReadonlySet<string>): boolean;
  /** Frame an extent given by Earth-centred points. */
  frameExtent(corners: readonly Vec3[]): boolean;
  /**
   * Look straight at a wall's corners from the side `outwards` points to, Earth-centred; while
   * the view stays on it, what stands before it is cut away. Undefined lets the wall go.
   */
  faceWall(
    wall: { readonly corners: readonly Vec3[]; readonly outwards: Vec3 } | undefined,
  ): boolean;
  /** The features shown now (layers that are off aside). */
  shownFeatures(): PickedFeature[];
  /** What dragging does; holding Alt switches to the other mode while it is held. */
  setPointerMode(mode: PointerMode): void;
  /** Point the camera at a shown feature; false when it is not shown. */
  frame(featureId: number): boolean;
  /** Colour features with open findings by their worst severity, by objectid. */
  mark(marks: ReadonlyMap<string, MarkSeverity>): void;
  /** Leave out the features of these classes (layers turned off); empty shows all. */
  hideClasses(classes: ReadonlySet<string>): void;
  /** Leave out these features (by objectid) and what they contain: drafts reshape them. */
  hideReplaced(objectids: ReadonlySet<string>): void;
  /** Outline the shapes drafts replace over the drafts (roadmap R4), or stop. */
  showBefore(on: boolean): void;
  /** Outline an earlier version's shape, read apart; undefined clears it. */
  showEarlier(batch: MeshBatch | undefined): void;
  /** Point the camera at everything shown. */
  frameAll(): void;
  /** Turn the camera to look north, keeping its distance and pitch. */
  faceNorth(): void;
  setTool(tool: Tool): void;
  /** Offer existing base sides during the first two clicks of a part outline. */
  setPartSideDrawing(drawing: PartSideDrawing | undefined): void;
  /** Highlight an ambiguous choice at its real height. */
  previewPartSide(index: number): void;
  /** Place the saved pick on the selected side, or dismiss the chooser with undefined. */
  choosePartSide(index: number | undefined): void;
  /**
   * Put the next corner `distance` metres from the last one, towards the pointer (a typed
   * length); false when there is no last corner or no pointer to aim with.
   */
  putCornerAlong(distance: number): boolean;
  /**
   * Put the next corner where a vertical line, Earth-centred and pointing up from below the
   * ground, meets the drawing plane (typed coordinates); false when it meets none.
   */
  putCornerOn(line: Ray): boolean;
  /**
   * With two corners down, the pointer or a typed length gives the rectangle on their side:
   * a click or `putCornerAlong` puts its other two corners.
   */
  setRectangle(on: boolean): void;
  /** Outline on the ground the area being loaded, Earth-centred; undefined clears it. */
  showLoading(area: { readonly centre: Vec3; readonly radius: number } | undefined): void;
  /**
   * Add a guide along the facade or drawn edge nearest the pointer, or parallel to it
   * `distance` metres away on the pointer's side; drawing snaps to guides until it ends.
   * False when no line is near the pointer.
   */
  addGuide(distance: number): boolean;
  /** Look straight down, north up, keeping the distance: the plan view for drawing. */
  topView(): void;
  /**
   * Outline where a defect in the stored data is (roadmap R5), Earth-centred lines over
   * everything, and point the camera at it; empty clears it.
   */
  showDefect(lines: readonly (readonly Vec3[])[]): void;
  /** Draw a terrain layer by its id, under the model and never picked; undefined removes it. */
  showTerrain(id: string, batch: MeshBatch | undefined): void;
  /** Draw a layer's detail near the camera in place of its coarser whole; undefined removes it. */
  showTerrainDetail(id: string, detail: TerrainDetail | undefined): void;
  /** Draw these terrain layers see-through, the others opaque. */
  seeThroughTerrain(ids: ReadonlySet<string>): void;
  /** Lay imagery on surfaces (ADR-0022), layers bottom first; empty clears it. */
  showImagery(layers: readonly ImageryLayer[]): void;
  /** Draw vector map layers' features, which drawing snaps to; empty clears them. */
  showMapFeatures(layers: readonly MapFeatures[]): void;
  /** The corners of a shown feature's own triangles, and the side they face; undefined when not shown. */
  surfaceOf(objectid: string): ShownSurface | undefined;
  /**
   * Outline, in the draft colour and seen through everything, where something not stored yet
   * would go (a terrain tile being imported), and point the camera at it; empty clears it.
   */
  showPlacement(lines: readonly (readonly Vec3[])[]): void;
  /** Draw Earth-centred corners as an open sketch or a finished outline. Empty hides it. */
  showSketch(points: readonly Vec3[], closed?: boolean): void;
  /**
   * Handles to drag over the view, in place of those shown, and Earth-centred lines that
   * outline the shape they move; empty for none.
   */
  showHandles(handles: readonly Handle[], lines: readonly (readonly Vec3[])[]): void;
  /** Features not in the database yet, drawn apart; undefined hides them. */
  showDrafts(batch: MeshBatch | undefined): void;
  /** Highlight one draft by objectid, or none. */
  selectDraft(objectid: string | undefined): void;
  /** Point the camera at a shown draft; false when it is not shown. */
  frameDraft(objectid: string): boolean;
  /** Change rendering and reference overlays without moving the view. */
  setAppearance(appearance: ViewAppearance): void;
  setColors(colors: ViewportColors): void;
  dispose(): void;
}

/** A terrain layer's cells within `radius` metres of an Earth-centred point, finer than its whole. */
export interface TerrainDetail {
  readonly batch: MeshBatch;
  readonly centre: Vec3;
  readonly radius: number;
}

/**
 * An image laid on a surface: a terrain layer's mesh as shown, a plane, or a wall. `uvs` give
 * each vertex's place in the image, 0 to 1 across it, v up from its bottom.
 */
/** A shown surface: its triangles' Earth-centred corners and the mean of their normals. */
export interface ShownSurface {
  readonly corners: readonly Vec3[];
  readonly facing: Vec3;
}

export interface Drape {
  readonly batch: MeshBatch;
  readonly uvs: Float32Array;
  readonly image: HTMLCanvasElement;
  /** Covers this circle in place of the layer's other drapes there: finer, close up. */
  readonly within?: { readonly centre: Vec3; readonly radius: number };
}

/** A map layer's imagery: its drapes and how opaque they are. */
export interface ImageryLayer {
  readonly id: string;
  readonly opacity: number;
  readonly drapes: readonly Drape[];
}

/** A vector map layer's features near the camera, Earth-centred. */
export interface MapFeatures {
  readonly layer: string;
  readonly features: readonly {
    readonly index: number;
    readonly lines: readonly (readonly Vec3[])[];
    /** Indices into lines for each polygon: the exterior followed by its holes. */
    readonly polygonRings: readonly (readonly number[])[];
    readonly points: readonly Vec3[];
    /** Corners that snap: the lines' own vertices. */
    readonly vertices: readonly Vec3[];
  }[];
}
