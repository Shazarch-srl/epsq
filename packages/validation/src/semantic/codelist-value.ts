import type { PropertyInput } from "@gromatica/core";
import { label } from "@gromatica/schema";
import type { Finding, Rule } from "../rule.ts";
import type { PropertyEditSubject } from "./property-value.ts";

/**
 * A code whose code space is a registered codelist must be one of its entries. A code without
 * a code space is checked against the list the project's profile binds to its property, if
 * any. Codes from unregistered code spaces are not checked: any authority may define codes
 * (OGC 20-010 §8.2.2.1, `codeSpace: URI [0..1]`) and Gromatica cannot know their values.
 * Code spaces are matched to CODELIST.url (https://docs.3dcitydb.org/1.2/3dcitydb/codelist-module/).
 */
export const codelistValue: Rule<PropertyEditSubject, { readonly defaultCodeList?: string }> = {
  id: "semantic.codelist-value",
  version: 2,
  category: "semantic",
  severity: "error",
  title: "Code is not in its codelist",
  defaults: {},
  check(subject, options) {
    const findings: Finding[] = [];
    const visit = (value: PropertyInput, path: string, fallback: string | undefined) => {
      const codeSpace = value.qualifiers?.codeSpace ?? fallback;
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
          message: `${label(path.split("/").at(-1) ?? path)}: ${value.value} is not one of the ${codelist.entries.size} codes of its list. Pick a code from the list.`,
          details: { property: subject.property, path, code: value.value, codeSpace },
        });
      }
      for (const child of value.children ?? []) {
        visit(child, `${path}/${child.name}`, undefined);
      }
    };
    for (const value of subject.values) visit(value, subject.property, options.defaultCodeList);
    return findings;
  },
};
