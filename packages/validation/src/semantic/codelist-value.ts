import type { PropertyInput } from "@groma/core";
import type { Finding, Rule } from "../rule.ts";
import type { PropertyEditSubject } from "./property-value.ts";

/**
 * A code whose code space is a registered codelist must be one of its entries. Codes from
 * unregistered code spaces are not checked: any authority may define codes (OGC 20-010 §8.2.2.1,
 * `codeSpace: URI [0..1]`) and Groma cannot know their values.
 * Code spaces are matched to CODELIST.url (https://docs.3dcitydb.org/1.2/3dcitydb/codelist-module/).
 */
export const codelistValue: Rule<PropertyEditSubject, Record<string, never>> = {
  id: "semantic.codelist-value",
  version: 1,
  category: "semantic",
  severity: "error",
  title: "Code is not in its codelist",
  defaults: {},
  check(subject) {
    const findings: Finding[] = [];
    const visit = (value: PropertyInput, path: string) => {
      const codeSpace = value.qualifiers?.codeSpace;
      const codelist =
        codeSpace === undefined ? undefined : subject.registry.codelists.get(codeSpace);
      if (
        codelist !== undefined &&
        typeof value.value === "string" &&
        !codelist.entries.has(value.value)
      ) {
        findings.push({
          ruleId: this.id,
          ruleVersion: this.version,
          severity: this.severity,
          objectid: subject.objectid,
          message: `${path}: code ${value.value} is not in the codelist ${codeSpace}. Pick one of its ${codelist.entries.size} codes.`,
          details: { property: subject.property, path, code: value.value, codeSpace },
        });
      }
      for (const child of value.children ?? []) visit(child, `${path}/${child.name}`);
    };
    for (const value of subject.values) visit(value, subject.property);
    return findings;
  },
};
