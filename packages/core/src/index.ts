export {
  addSource,
  appendOperation,
  type ChangeSet,
  type ChangeSetError,
  type ChangeSetStatus,
  commit,
  createChangeSet,
  markValidated,
  type Operation,
  reject,
} from "./change-set.ts";
export type {
  ClassCount,
  Envelope,
  FeatureDetail,
  FeatureProvenance,
  FeatureSummary,
  FeatureVersionRecord,
  PropertyReference,
  PropertyValue,
} from "./feature.ts";
export { valueOrigin } from "./feature.ts";
export {
  collectEdits,
  type DomainOperation,
  MAX_OBJECTIDS,
  type NamedPropertyInput,
  type OperationError,
  type PropertyInput,
  parseOperation,
  type RevertPropertyParams,
  type SetPropertyParams,
} from "./operations.ts";
export type { Agent, AgentKind, Source, SourceKind } from "./provenance.ts";
export { err, ok, type Result } from "./result.ts";
