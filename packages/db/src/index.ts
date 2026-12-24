export { type Access, decideAccess, probeAccess } from "./access.ts";
export {
  aggregateFeatures,
  type FeatureGroup,
  type FeatureGroups,
  type Figures,
} from "./aggregate.ts";
export {
  readTexturedPolygons,
  readTextureImage,
  readThemes,
  type TexturedPolygon,
  type Theme,
} from "./appearances.ts";
export {
  type AttributeInUse,
  attributesOf,
} from "./attributes.ts";
export {
  type DumpPrograms,
  type RestoreTools,
  restoreProject,
  runBackup,
  runRestore,
} from "./backup.ts";
export { buildingPartsPlan, buildingPartsSource } from "./building-parts.ts";
export { classChangeSource } from "./class-change.ts";
export { type CodelistInput, registerCodelist } from "./codelists.ts";
export {
  type CommitError,
  type CommitInput,
  type CommitResult,
  type FeatureVersion,
  writeCommit,
} from "./commit.ts";
export { compareChangeSet } from "./compare.ts";
export {
  type CrsChoice,
  type CrsParts,
  crsParts,
  type DatabaseCrs,
  databaseCrs,
  measureRefusal,
  searchProjectedCrs,
} from "./crs.ts";
export { type DatabaseFacts, openableCityDb, readDatabaseFacts } from "./database-facts.ts";
export { failureMessage } from "./failure-message.ts";
export { type FeatureRow, featureTable } from "./feature-table.ts";
export {
  type ContainedRow,
  CURRENT,
  classesOf,
  countByClass,
  currentAmong,
  getFeature,
  listFeatures,
  partsAround,
  propertyNamesOf,
} from "./features.ts";
export { findFeatures, type SelectionQuery, selectFeatures } from "./find-features.ts";
export { readGeometryTree } from "./geometry-tree.ts";
export { grantEditing, grantReading } from "./grants.ts";
export { featureHistory, withChanges } from "./history.ts";
export { interpretProperties, type PropertyRow } from "./interpret.ts";
export {
  type ChangeSetSummary,
  type FindingInput,
  findOrCreateModel,
  findOrCreatePerson,
  insertChangeSet,
  insertOperation,
  insertSource,
  linkSource,
  listChangeSets,
  listFindings,
  listSources,
  loadChangeSet,
  replaceFindings,
  type StoredFinding,
  setChangeSetStatus,
  waiveFinding,
} from "./ledger.ts";
export {
  CRS_CATALOG,
  localServerSuits,
  prepareCrsCatalog,
  readServerFacts,
  type ServerFacts,
} from "./local-server.ts";
export {
  addFacadeImage,
  addMapLayer,
  type DrapeOn,
  type FacadeImage,
  type FacadePoint,
  facadeImageBytes,
  type HeightsHere,
  heightsAt,
  listFacadeImages,
  listMapLayers,
  type MapLayer,
  type MapLayerData,
  type MapLayerDisplay,
  type MapLayerKind,
  mapFeatureProperties,
  mapFeaturesNear,
  type NewFacadeImage,
  type NewMapFeature,
  type NewMapLayer,
  type PlacedMapFeature,
  retireFacadeImage,
  retireMapLayer,
  setFacadePoints,
  setMapLayerDisplay,
} from "./map-layers.ts";
export {
  type BBox,
  bboxAround,
  type FeatureExtent,
  readFeatureExtent,
  readMeshes,
  readVersionMesh,
  type Transform,
  transformPoints,
} from "./meshes.ts";
export { loadRegistry, readMetadata } from "./metadata.ts";
export { applyMigrations, type Migration, readMigrations } from "./migrations.ts";
export { groundIn, reprojectPlan } from "./placement.ts";
export {
  CITYDB_SCRIPTS,
  type CityDbSetup,
  deleteProject,
  inDatabase,
  type NewProject,
  type OwnerSession,
  type PreparationFailure,
  type ProjectTools,
  prepareProject,
  runCityDbSetup,
  runDataLoad,
} from "./project.ts";
export { provChangeSets } from "./prov.ts";
export type { Queryable } from "./queryable.ts";
export { type ReadLimits, type ReadRows, readOnlyQuery } from "./read-only.ts";
export { removalTree } from "./removal.ts";
export {
  type CodeListCount,
  countMissing,
  countOutsideLists,
  type RequirementCount,
} from "./requirements.ts";
export { type ContainedSurface, containedSurfaces, featureShell } from "./surfaces.ts";
export {
  addTerrain,
  type GroundReading,
  groundAlongOutline,
  knownSrid,
  listTerrains,
  type NewTerrain,
  readTerrainGrid,
  retireTerrain,
  type TerrainAt,
  type TerrainLayer,
  terrainMesh,
  terrainsAt,
  toEcef,
  transformBetween,
} from "./terrain.ts";
export { readStoredTextures } from "./textures.ts";
export { versioningHistory } from "./versioning.ts";
