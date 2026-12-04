export type Severity = "error" | "warning" | "info";
export type RuleCategory = "geometry" | "semantic" | "completeness" | "provenance" | "concurrency";

/** A validation result. Stored in `groma.finding` with `(ruleId, ruleVersion)`. */
export interface Finding {
  readonly ruleId: string;
  readonly ruleVersion: number;
  readonly severity: Severity;
  readonly objectid?: string;
  /** Written for the person fixing the model: what, where, what to do. */
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
}

/** A pure check. Bump `version` whenever its behaviour changes. */
export interface Rule<Subject, Options> {
  readonly id: string;
  readonly version: number;
  readonly category: RuleCategory;
  readonly severity: Severity;
  readonly title: string;
  readonly defaults: Options;
  check(subject: Subject, options: Options): Finding[];
}
