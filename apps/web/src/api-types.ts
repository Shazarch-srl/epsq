/** Shapes of API answers the editor reads, as apps/server sends them. */
import type { ChangeSet } from "@epsq/core";
import type { Vec3 } from "@epsq/geometry";
import type { PropertyView } from "@epsq/schema";
import type { ImageryService } from "./map-imagery.ts";
import type { MapFeatures } from "./viewport/viewport.ts";

/** A property of a class, marked when the project's profile requires it. */
export type ClassPropertyView = PropertyView & { readonly required?: true };

export interface StoredFinding {
  readonly id: string;
  readonly ruleId: string;
  readonly ruleVersion: number;
  readonly severity: "error" | "warning" | "info";
  readonly objectid?: string;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly status: "open" | "resolved" | "waived";
  readonly waiverReason?: string;
  /** False when the finding guards an invariant and must be fixed, not accepted. */
  readonly waivable: boolean;
  /** The same for findings of the same problem, which can be accepted together. */
  readonly kind: string;
  /** Whether it prevents the commit, under the project's profile. */
  readonly blocking: boolean;
}

/** A current feature's shape checked as stored, as `GET /geometry-check` sends it (R5). */
export interface GeometryCheck {
  readonly polygons: number;
  readonly findings: readonly (Pick<
    StoredFinding,
    "ruleId" | "severity" | "objectid" | "message" | "details"
  > & {
    readonly at: DefectLines;
  })[];
}

/** Where a defect is, Earth-centred lines: a polygon's rings or a shell's edges. */
export type DefectLines = readonly (readonly Vec3[])[];

/** The onboarding case installed with the database, as `GET /case` sends it (roadmap R2). */
export interface InstalledCase {
  readonly title: string;
  readonly summary: string;
  /** Where its guided assignment is, in the EPSq repository. */
  readonly tutorial: string;
  /** The assignment's page under `/case/guide/`, where the case ships one to read. */
  readonly guide?: string;
  /** Official source of the model used by the case. */
  readonly modelSource?: string;
  readonly steps: readonly { readonly step: string; readonly done: boolean }[];
}

/** The project's completeness profile, as `GET /profile` sends it. */
export interface Profile {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly required: readonly { readonly class: string; readonly properties: readonly string[] }[];
  /** Property → code list URL for its codes without a code space. */
  readonly codeLists: Readonly<Record<string, string>>;
  readonly blocking: readonly string[];
}

/** One profile requirement for one concrete class, as `GET /completeness` sends it. */
export interface RequirementCount {
  readonly className: string;
  readonly property: string;
  readonly features: number;
  readonly missing: number;
}

/** What POST /completeness counts in a selection, with the features that lack the property. */
export interface SelectionRequirementCount extends RequirementCount {
  readonly objectids: readonly string[];
}

/** Features with a property the profile binds to a code list, and with a code outside it. */
export interface CodeListCount {
  readonly className: string;
  readonly property: string;
  readonly list: string;
  readonly features: number;
  readonly outside: number;
}

export interface ChangeSetView {
  readonly changeSet: ChangeSet;
  readonly findings: readonly StoredFinding[];
}

export interface ChangeSetSummary {
  readonly id: string;
  readonly intent: string;
  readonly status: ChangeSet["status"];
  readonly authorName: string;
  readonly createdAt: string;
  readonly operationCount: number;
}

export interface FeatureVersion {
  readonly objectid: string;
  readonly previousId: number;
  readonly newId: number;
}

/** A terrain reference layer (ADR-0021), as `GET /terrains` sends it. */
export interface TerrainLayer {
  readonly id: string;
  readonly name: string;
  readonly source: {
    readonly title: string;
    readonly capturedAt?: string;
    readonly checksum?: string;
  };
  readonly srid: number;
  readonly verticalSrid?: number;
  readonly west: number;
  readonly north: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly columns: number;
  readonly rows: number;
  readonly minHeight: number;
  readonly maxHeight: number;
  readonly addedBy: string;
  readonly addedAt: string;
}

/** A map layer over the model (ADR-0022), as `GET /map-layers` lists it, bottom first. */
export interface MapLayer {
  readonly id: string;
  readonly kind: "wms" | "wmts" | "xyz" | "vector";
  readonly name: string;
  readonly source: {
    readonly title: string;
    readonly uri?: string;
    readonly license?: string;
    readonly checksum?: string;
  };
  /** What the editor read from the service's capabilities (map-imagery.ts). */
  readonly service?: ImageryService;
  readonly srid?: number;
  readonly featureCount?: number;
  readonly draped: boolean;
  readonly height: number;
  readonly opacity: number;
  readonly position: number;
  readonly addedBy: string;
  readonly addedAt: string;
}

/** A vector layer's features near a point, as `GET /map-layers/:id/features` places them. */
export interface PlacedMapFeatures {
  readonly features: MapFeatures["features"];
  /** More lie there than were answered. */
  readonly more: boolean;
}

/** An image laid on a facade (ADR-0022), its points Earth-centred. */
export interface FacadeImage {
  readonly id: string;
  readonly name: string;
  readonly source: {
    readonly id: string;
    readonly kind: string;
    readonly title: string;
    readonly capturedAt?: string;
  };
  readonly surface: string;
  readonly width: number;
  readonly height: number;
  readonly points: readonly { readonly image: readonly [number, number]; readonly at: Vec3 }[];
  readonly addedBy: string;
  readonly addedAt: string;
}

/** An appearance theme of current features (ADR-0025); `null` names those without one. */
export interface TextureTheme {
  readonly theme: string | null;
  readonly features: number;
}

/** Heights at a point side by side (`POST /heights`). */
export interface HeightsHere {
  readonly at: Vec3;
  readonly databaseSrid: number;
  readonly terrains: readonly {
    readonly id: string;
    readonly name: string;
    readonly verticalSrid?: number;
    readonly height: number;
  }[];
  readonly references: readonly {
    readonly layerId: string;
    readonly name: string;
    readonly index: number;
    readonly height: number;
    readonly distance: number;
  }[];
}

/** The terrain's lowest and highest heights along an outline, as `POST /terrains/ground` reads them. */
export interface GroundReading {
  readonly lowest: number;
  readonly highest: number;
  readonly layer: {
    readonly id: string;
    readonly name: string;
    readonly sourceId: string;
    readonly verticalSrid?: number;
  };
}
