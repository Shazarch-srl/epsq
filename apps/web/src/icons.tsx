/**
 * EPSq's one icon set (docs/ux/guidelines.md, "One icon set"): Material Design Icons
 * (`@mdi/js`, Apache 2.0) on a 24 px grid, filled, in `currentColor`. Code names icons by
 * meaning; this file is the only place that knows which glyph stands for which meaning, so one
 * icon keeps one meaning everywhere. Only the glyphs imported here reach the bundle.
 */
import {
  mdiAlertCircleOutline,
  mdiAlertOutline,
  mdiArrowAll,
  mdiArrowDown,
  mdiArrowUp,
  mdiAxisZArrow,
  mdiBench,
  mdiBookOpenPageVariantOutline,
  mdiBorderBottomVariant,
  mdiBorderNoneVariant,
  mdiBorderVertical,
  mdiBridge,
  mdiBullseye,
  mdiBusStop,
  mdiChartTimelineVariant,
  mdiCheck,
  mdiChevronDown,
  mdiChevronRight,
  mdiCircleEditOutline,
  mdiCircleOpacity,
  mdiClipboardAlertOutline,
  mdiClose,
  mdiCodeTags,
  mdiCogOutline,
  mdiCompare,
  mdiCreationOutline,
  mdiCrosshairsGps,
  mdiCubeOutline,
  mdiCursorDefaultOutline,
  mdiCylinder,
  mdiDatabaseImportOutline,
  mdiDatabaseOutline,
  mdiDockLeft,
  mdiDockRight,
  mdiDomain,
  mdiDomainSwitch,
  mdiDoor,
  mdiDotsGrid,
  mdiDotsHorizontal,
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiFence,
  mdiFileDocumentOutline,
  mdiFileTreeOutline,
  mdiFilterVariant,
  mdiFitToPageOutline,
  mdiFitToScreenOutline,
  mdiFloorPlan,
  mdiFormatListBulleted,
  mdiFormatVerticalAlignBottom,
  mdiFormatVerticalAlignTop,
  mdiFountain,
  mdiGrass,
  mdiGroup,
  mdiHelpCircleOutline,
  mdiHistory,
  mdiHomeRoof,
  mdiImageOutline,
  mdiInformationOutline,
  mdiKeyboardOutline,
  mdiLaptop,
  mdiLayersOutline,
  mdiLayersTriple,
  mdiLightbulbOutline,
  mdiLinkVariant,
  mdiMagnify,
  mdiMapMarkerOutline,
  mdiMinusCircleOutline,
  mdiNavigation,
  mdiOfficeBuildingOutline,
  mdiOpenInNew,
  mdiPalette,
  mdiPaperclip,
  mdiPencilOutline,
  mdiPillar,
  mdiPineTree,
  mdiPlus,
  mdiPlusCircleOutline,
  mdiPostLamp,
  mdiPuzzleOutline,
  mdiRoadVariant,
  mdiRotateRight,
  mdiRulerSquare,
  mdiScissorsCutting,
  mdiShapeOutline,
  mdiSignDirection,
  mdiSofaOutline,
  mdiSourceBranch,
  mdiSourceCommit,
  mdiSquareOutline,
  mdiStop,
  mdiStorefrontOutline,
  mdiTagOutline,
  mdiTerrain,
  mdiTextureBox,
  mdiTrain,
  mdiTrashCanOutline,
  mdiTrayArrowDown,
  mdiTree,
  mdiTuneVariant,
  mdiTunnelOutline,
  mdiUndoVariant,
  mdiVectorPolyline,
  mdiVectorUnion,
  mdiViewGridOutline,
  mdiWall,
  mdiWaves,
  mdiWeb,
  mdiWindowClosedVariant,
} from "@mdi/js";
import type { CSSProperties } from "react";

const PATHS = {
  // Tools and the 3D view
  /** A drag turns the view. */
  navigate: mdiArrowAll,
  /** The pointer: a drag draws a selection box. */
  select: mdiCursorDefaultOutline,
  /** Bring something in from outside. */
  import: mdiTrayArrowDown,
  /** Frame the selection. */
  frame: mdiFitToScreenOutline,
  /** Frame the loaded area. */
  area: mdiFitToPageOutline,
  /** The top (plan) view. */
  top: mdiFloorPlan,
  "view-appearance": mdiTuneVariant,
  /** Which way is north. */
  north: mdiNavigation,
  /** The keys and gestures. */
  keys: mdiKeyboardOutline,
  /** Where the pointer is. */
  pointer: mdiCrosshairsGps,
  /** Heights at a point side by side: model, terrain, references. */
  heights: mdiAxisZArrow,

  // Panels and actions
  eye: mdiEyeOutline,
  hidden: mdiEyeOffOutline,
  /** Drawn see-through, to what lies behind or under it. */
  "see-through": mdiCircleOpacity,
  /** Up or down in a drawing order. */
  "move-up": mdiArrowUp,
  "move-down": mdiArrowDown,
  /** This one alone. */
  isolate: mdiBullseye,
  "fold-left": mdiDockLeft,
  "fold-right": mdiDockRight,
  help: mdiHelpCircleOutline,
  info: mdiInformationOutline,
  edit: mdiPencilOutline,
  undo: mdiUndoVariant,
  remove: mdiMinusCircleOutline,
  add: mdiPlus,
  close: mdiClose,
  /** A file given with a question, such as a photo for the Assistant. */
  attach: mdiPaperclip,
  check: mdiCheck,
  search: mdiMagnify,
  /** Narrow a search by class, attribute or area. */
  filter: mdiFilterVariant,
  more: mdiDotsHorizontal,
  link: mdiLinkVariant,
  external: mdiOpenInNew,
  expand: mdiChevronDown,
  collapse: mdiChevronRight,
  /** The official documentation: the standard. */
  standard: mdiBookOpenPageVariantOutline,
  /** Ask EPSq: a language model answers, and prepares drafts. */
  ask: mdiCreationOutline,
  /** Sends a question to the assistant. */
  send: mdiArrowUp,
  /** Stops what is under way. */
  stop: mdiStop,
  /** CityGML names beside plain labels. */
  names: mdiCodeTags,
  layers: mdiLayersOutline,

  // Inspector sections and change sets
  attributes: mdiFormatListBulleted,
  /** Attributes the data provider added (CityGML Generics). */
  generic: mdiTagOutline,
  structure: mdiFileTreeOutline,
  shape: mdiCubeOutline,
  extent: mdiRulerSquare,
  history: mdiHistory,
  compare: mdiCompare,
  source: mdiFileDocumentOutline,
  commit: mdiSourceCommit,
  draft: mdiCircleEditOutline,
  new: mdiPlusCircleOutline,
  missing: mdiClipboardAlertOutline,
  error: mdiAlertCircleOutline,
  warning: mdiAlertOutline,

  // Faces of modules and classes (presentation layer, ADR-0016)
  building: mdiOfficeBuildingOutline,
  "building-part": mdiDomain,
  roof: mdiHomeRoof,
  /** Cut a feature in pieces along a line. */
  split: mdiScissorsCutting,
  /** Join features into one. */
  merge: mdiVectorUnion,
  wall: mdiWall,
  surface: mdiSquareOutline,
  /** Give a feature or a surface another class: a new one takes its place. */
  "class-change": mdiDomainSwitch,
  // Boundary surfaces by the side of the volume they bound (OGC 20-010, Construction).
  /** The base a construction stands on. */
  ground: mdiBorderBottomVariant,
  /** A division inside, such as a wall shared with an adjoining building. */
  "interior-wall": mdiBorderVertical,
  /** A virtual surface, dotted like one: nothing is built there. */
  closure: mdiBorderNoneVariant,
  /** A level surface facing up that is stood on: a floor, a terrace. */
  floor: mdiFormatVerticalAlignBottom,
  /** A level surface facing down, seen from below: a ceiling, an overhang's underside. */
  ceiling: mdiFormatVerticalAlignTop,
  window: mdiWindowClosedVariant,
  door: mdiDoor,
  storey: mdiLayersTriple,
  room: mdiSofaOutline,
  installation: mdiPuzzleOutline,
  tree: mdiTree,
  conifer: mdiPineTree,
  "plant-cover": mdiGrass,
  water: mdiWaves,
  "land-use": mdiTextureBox,
  road: mdiRoadVariant,
  square: mdiViewGridOutline,
  railway: mdiTrain,
  bridge: mdiBridge,
  tunnel: mdiTunnelOutline,
  relief: mdiTerrain,
  /** Map layers over the model: imagery and vector data (ADR-0022). */
  "map-layers": mdiLayersOutline,
  /** Imagery linked from a map service. */
  "map-service": mdiWeb,
  /** Vector data from a file. */
  "vector-layer": mdiVectorPolyline,
  /** An image laid on a facade. */
  "facade-image": mdiImageOutline,
  object: mdiShapeOutline,
  group: mdiGroup,
  appearance: mdiPalette,
  "point-cloud": mdiDotsGrid,
  dynamizer: mdiChartTimelineVariant,
  versioning: mdiSourceBranch,
  // EPSq Desktop's projects (ADR-0030)
  /** A local project, on this computer. */
  "local-project": mdiLaptop,
  /** A 3DCityDB managed elsewhere, reached through a saved connection. */
  connection: mdiDatabaseOutline,
  /** Requests to start from in the Assistant. */
  requests: mdiLightbulbOutline,
  /** The example that comes with EPSq Desktop (ADR-0033). */
  example: mdiMapMarkerOutline,
  /** A saved project's settings. */
  settings: mdiCogOutline,
  /** A backup made into a new local project. */
  "restore-backup": mdiDatabaseImportOutline,
  furniture: mdiBench,
  lamp: mdiPostLamp,
  bin: mdiTrashCanOutline,
  bollard: mdiPillar,
  sign: mdiSignDirection,
  kiosk: mdiStorefrontOutline,
  "bus-stop": mdiBusStop,
  fountain: mdiFountain,
  fence: mdiFence,

  // Shapes the object tools make
  box: mdiCubeOutline,
  post: mdiCylinder,
  rotate: mdiRotateRight,
} as const satisfies Record<string, string>;

export type IconName = keyof typeof PATHS;

/** True when `name` is an icon of the set, e.g. one named by presentation data. */
export const isIconName = (name: string): name is IconName => Object.hasOwn(PATHS, name);

/** An icon from the set; decorative, so the control around it carries the name. */
export function Icon(props: {
  readonly name: IconName;
  /** Side in px; 20 by default. */
  readonly size?: number;
  readonly style?: CSSProperties;
}) {
  const size = props.size ?? 20;
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      style={props.style}
    >
      <path d={PATHS[props.name]} />
    </svg>
  );
}
