import type { ChangeSet } from "@gromatica/core";
import type { Rule } from "../rule.ts";

/** A change set names at least one source before it can be committed (ADR-0004). */
export const changeSetSource: Rule<ChangeSet, Record<string, never>> = {
  id: "provenance.change-set-source",
  version: 1,
  category: "provenance",
  severity: "error",
  title: "Change set has no source",
  defaults: {},
  check(changeSet) {
    if (changeSet.sourceIds.length > 0) return [];
    return [
      {
        ruleId: this.id,
        ruleVersion: this.version,
        severity: this.severity,
        message:
          "This change set has no source. Add the survey, dataset or document the new values come from.",
        details: {},
      },
    ];
  },
};
