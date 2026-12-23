import type { PropertyInput } from "@epsq/core";
import { label, propertyDef, type Registry, toPropertyRows } from "@epsq/schema";
import type { Finding, Rule } from "../rule.ts";

/** One edited property of one feature, as a change set would leave it. */
export interface PropertyEditSubject {
  readonly registry: Registry;
  readonly objectid: string;
  readonly className: string;
  /** Qualified property name. */
  readonly property: string;
  readonly values: readonly PropertyInput[];
}

/**
 * The edited property exists on the feature's class and every value fits its data type, as
 * the 3DCityDB schema mapping declares them (ADR-0002).
 */
export const propertyValue: Rule<PropertyEditSubject, Record<string, never>> = {
  id: "semantic.property-value",
  version: 1,
  category: "semantic",
  severity: "error",
  title: "Value does not fit the property",
  defaults: {},
  check(subject) {
    const finding = (message: string, details: Record<string, unknown>): Finding => ({
      ruleId: this.id,
      ruleVersion: this.version,
      severity: this.severity,
      objectid: subject.objectid,
      message,
      details: { property: subject.property, ...details },
    });
    const { registry, className, property } = subject;
    const defFor = (type?: string) => propertyDef(registry, className, property, type);
    if (defFor() === undefined) {
      return [
        finding(
          `A ${label(subject.className).toLowerCase()} has no property “${label(subject.property)}”. Choose one of its properties.`,
          { problem: "unknown-property" },
        ),
      ];
    }
    return subject.values.flatMap((value, index) => {
      const def = defFor(value.type);
      const problems = def === undefined ? [] : toPropertyRows(registry, def, value).problems;
      return problems.map((problem) =>
        finding(`${label(problem.path.split("/").at(-1) ?? problem.path)}: ${problem.message}`, {
          problem: problem.code,
          path: problem.path,
          valueIndex: index,
        }),
      );
    });
  },
};
