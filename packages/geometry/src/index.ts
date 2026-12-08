export {
  AREA_CLASSES,
  type AreaClass,
  type AreaInput,
  areaProperty,
  buildArea,
} from "./area.ts";
export {
  BUILDING_CLASS,
  type BuildingInput,
  type BuildingProblem,
  buildBuilding,
  buildShell,
  type Roof,
  type ShellSurface,
} from "./building.ts";
export {
  assembleBuilding,
  BUILDING_BOUNDARY_PROPERTY,
  BUILDING_PART_CLASS,
  BUILDING_PART_PROPERTY,
  type BuildingPartsSnapshot,
  type BuildingPartsSource,
  buildBuildingPart,
  extendBuilding,
  mainPartId,
  PART_SOLID_PROPERTY,
  PART_SURFACE_PROPERTY,
  snapBuildingPartCorner,
} from "./building-parts.ts";
export type { GeometryTree, NewFeature, NewGeometry, NewPolygon } from "./feature-tree.ts";
export {
  type Footprint,
  type FootprintProblem,
  isRectangle,
  MIN_AREA,
  MIN_EDGE,
  type Snap,
  SQUARE_UP_TOLERANCE,
  selfIntersection,
  signedArea,
  snap,
  squareUp,
  toFootprint,
  type Vec2,
} from "./footprint.ts";
export { type GlbObject, readGlb, type Triangle, zUp } from "./glb.ts";
export {
  applyImageMap,
  fitImageMap,
  type ImageMap,
  imageOnPlane,
  invertImageMap,
  type MatchedPoint,
  offPlane,
  onPlane,
  type PlaneFrame,
  planeFrameOf,
  residuals,
} from "./image-map.ts";
export {
  type MergeProblem,
  mergeFootprints,
  mergeParts,
  type PartMerge,
} from "./merge.ts";
export {
  type BatchSurface,
  buildMeshBatch,
  decodeMeshBatch,
  encodeMeshBatch,
  type MeshBatch,
  surfaceMeshBatch,
} from "./mesh-batch.ts";
export {
  type MeshBuilding,
  type MeshBuildingInput,
  type MeshSurfaceKind,
  meshBuilding,
} from "./mesh-import.ts";
export {
  type Built,
  buildObject,
  buildTree,
  MIN_SIZE,
  OBJECT_CLASSES,
  OBJECT_PRESETS,
  type ObjectClass,
  type ObjectInput,
  type ObjectPreset,
  type ObjectShape,
  TREE_CLASS,
  TREE_PRESETS,
  type TreeInput,
  type TreePreset,
  treeAttributes,
} from "./objects.ts";
export {
  FILLING_PROPERTY,
  inWall,
  OPENING_CLASS,
  type Opening,
  type OpeningKind,
  type OpeningProblem,
  type OpeningsInput,
  onWall,
  openingCorners,
  pendingShell,
  readOpenings,
  rectangleBetween,
  type Shell3,
  type ShellSurface3,
  shapeOpenings,
  snapInWall,
  WALL_CLASS,
  type WallFrame,
  wallAt,
  wallFrame,
} from "./openings.ts";
export {
  newellNormal,
  openRing,
  type Polygon,
  planarityDeviation,
  type Vec3,
} from "./planarity.ts";
export {
  correctRoof,
  type ExistingSurface,
  joinable,
  type PartProblem,
  type PartShape,
  type ReadOptions,
  type RoofCorrection,
  readPart,
} from "./roof-correction.ts";
export { analyseShell, type Segment, type ShellAnalysis } from "./shell.ts";
export {
  CLOSURE_CLASS,
  type CutFootprint,
  type CutProblem,
  cutFootprint,
  KEPT_BY_CONTINUING,
  type PartSplit,
  type PieceRoof,
  splitPart,
} from "./split.ts";
export {
  checkedGrid,
  type GridResult,
  gridHeights,
  gridWindow,
  groundAlong,
  heightAt,
  MAX_CELLS,
  readAsciiGrid,
  readXyz,
  type TerrainGrid,
  terrainSurface,
} from "./terrain.ts";
export { readGeoTiff } from "./terrain-geotiff.ts";
export { type Triangulation, triangulate } from "./triangulate.ts";
export {
  readGeoJson,
  readGeoPackageGeometry,
  readShapefile,
  readWkb,
  type ShapefileParts,
  sridIn,
  type VectorFeature,
  type VectorGeometry,
  type VectorResult,
} from "./vector-files.ts";
