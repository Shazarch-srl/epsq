import { isSubclass, label, type Registry } from "@gromatica/schema";
import type { Profile } from "../profile.ts";
import type { Rule } from "../rule.ts";

/** A feature as a change set would leave it: its class and the properties it has values for. */
export interface FeatureSubject {
  readonly registry: Registry;
  readonly profile: Profile;
  readonly objectid: string;
  readonly className: string;
  /** Qualified names of the top-level properties with at least one value. */
  readonly properties: ReadonlySet<string>;
}

/**
 * Every property the profile requires of the feature's class, or of a class it inherits
 * from, has a value (docs/architecture/validation.md, "Completeness profiles").
 */
export const requiredProperty: Rule<FeatureSubject, Record<string, never>> = {
  id: "completeness.required-property",
  version: 1,
  category: "completeness",
  severity: "warning",
  title: "Required property is missing",
  defaults: {},
  check(subject) {
    const { registry, profile } = subject;
    const missing = new Set(
      profile.required
        .filter((r) => isSubclass(registry, subject.className, r.class))
        .flatMap((r) => r.properties)
        .filter((p) => !subject.properties.has(p)),
    );
    return [...missing].map((property) => ({
      ruleId: this.id,
      ruleVersion: this.version,
      severity: this.severity,
      objectid: subject.objectid,
      message: `${label(property)} is missing: the profile “${profile.title}” asks for it on every ${label(subject.className).toLowerCase()}. Add it in the inspector.`,
      details: { property, profile: `${profile.id}@${profile.version}` },
    }));
  },
};
