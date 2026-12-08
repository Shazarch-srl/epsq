/**
 * Provenance vocabulary, aligned with W3C PROV and the `epsq` ledger schema.
 * See docs/architecture/data-reliability.md.
 */

export type AgentKind = "person" | "software" | "llm";

/** Who performs an operation. LLM agents always carry provider and exact model id. */
export type Agent =
  | {
      readonly id: string;
      readonly kind: "person" | "software";
      readonly name: string;
      readonly version?: string;
    }
  | {
      readonly id: string;
      readonly kind: "llm";
      readonly name: string;
      readonly model: { readonly provider: string; readonly id: string };
    };

/** Every kind of source, in the order forms offer them. */
export const SOURCE_KINDS = ["dataset", "survey", "import", "derived", "manual", "llm"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Where data comes from. */
export interface Source {
  readonly id: string;
  readonly kind: SourceKind;
  readonly title: string;
  readonly uri?: string;
  readonly license?: string;
  /** e.g. "EPSG:25833" */
  readonly crs?: string;
  /** ISO 8601 date or date-time of capture. */
  readonly capturedAt?: string;
  readonly accuracyMeters?: number;
  readonly checksum?: string;
}
