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
  type BuildingPartSide,
  buildingPartSideContains,
  buildingPartSideHeight,
  buildingPartSides,
  pointOnBuildingPartSide,
  snapBuildingPartCorner,
} from "./building-part-sides.ts";
export {
  assembleBuilding,
  type BuildingPartsSnapshot,
  type BuildingPartsSource,
  buildBuildingPart,
  extendBuilding,
  mainPartId,
  PART_SOLID_PROPERTY,
  PART_SURFACE_PROPERTY,
  partProblem,
} from "./building-parts.ts";
export { epsgCodesOf, epsgOf } from "./crs-name.ts";
export { type CrsView, crsView, crsViewPoints, fromCrsView, toCrsView } from "./crs-view.ts";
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
  pickOnPlane,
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
  leavesAsCommitted,
  type WallOpenings,
  withOpenings,
  withoutOpenings,
} from "./opening-edits.ts";
export { noWallForOpenings } from "./opening-refusal.ts";
export {
  carryOpenings,
  FILLING_PROPERTY,
  inView,
  OPENING_CLASS,
  type Opening,
  type OpeningKind,
  type OpeningProblem,
  type OpeningsInput,
  openingCorners,
  openingsOfTree,
  pendingShell,
  placeAround,
  type Ray,
  type RebuiltTree,
  type Repeat,
  rayInWall,
  readOpenings,
  rectangleBetween,
  repeatOpening,
  type Shell3,
  type ShellSurface3,
  type StandingOpening,
  shapeOpenings,
  snapInWall,
  standingOpenings,
  WALL_CLASS,
  type WallFrame,
  type WallView,
  wallFrame,
  wallUnderRay,
  wallView,
  wallViewPoints,
} from "./openings.ts";
export {
  openingsFromPhoto,
  type PhotoOpening,
  type PlacedOpening,
  wallPhotoMap,
} from "./openings-from-photo.ts";
export {
  BUILDING_BOUNDARY_PROPERTY,
  BUILDING_PARTS,
  CONSTRUCTION_CLASS,
  containedFeatures,
  type PartRelation,
} from "./part-relation.ts";
export {
  type Facing,
  facingOf,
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
export { placeAtHeight, shapeRings } from "./shape-lines.ts";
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
  classifySurfaces,
  SURFACE_CLASSES,
  type SurfaceClassesInput,
  type SurfaceClassProblem,
} from "./surface-classes.ts";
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
export {
  fitTextureMap,
  overlapsImage,
  type Pixels,
  type Rectification,
  rectificationOf,
  rectifiedCorners,
  rectifyPixels,
  type StraightPhoto,
  straightenPhoto,
  type TexturedPoint,
  type TexturedRings,
  type TextureMap,
  textureCoordinate,
  texturedMesh,
  textureMapOfImage,
  textureMapOfPoints,
  texturePolygon,
} from "./texture-map.ts";
export { type Triangulation, triangulate } from "./triangulate.ts";
export { toCentimetre } from "./units.ts";
export { add, cross, distance, dot, magnitude, scale, sub, unit } from "./vector.ts";
export {
  readGeoJson,
  readGeoPackageGeometry,
  readShapefile,
  readWkb,
  type ShapefileParts,
  type VectorFeature,
  type VectorGeometry,
  type VectorResult,
} from "./vector-files.ts";
export { type OpeningWall, openingWalls, wallFacing, wallOutline } from "./wall-reading.ts";
