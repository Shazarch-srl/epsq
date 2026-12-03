export {
  type BuildingInput,
  type BuildingProblem,
  buildBuilding,
  buildShell,
  type Roof,
  type ShellSurface,
} from "./building.ts";
export type { NewFeature, NewGeometry, NewPolygon } from "./feature-tree.ts";
export {
  type Footprint,
  type FootprintProblem,
  isRectangle,
  MIN_AREA,
  MIN_EDGE,
  type Snap,
  signedArea,
  snap,
  toFootprint,
  type Vec2,
} from "./footprint.ts";
export {
  type BatchSurface,
  buildMeshBatch,
  decodeMeshBatch,
  encodeMeshBatch,
  type MeshBatch,
} from "./mesh-batch.ts";
export { newellNormal, type Polygon, planarityDeviation, type Vec3 } from "./planarity.ts";
export { type Triangulation, triangulate } from "./triangulate.ts";
