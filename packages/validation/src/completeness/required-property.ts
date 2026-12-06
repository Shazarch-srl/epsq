import { isSubclass, label, partProperties, type Registry } from "@epsq/schema";
import type { Profile } from "../profile.ts";
import type { Finding, Rule } from "../rule.ts";

/** A feature as a change set would leave it: its class and the properties it has values for. */
export interface FeatureSubject {
  readonly registry: Registry;
  readonly profile: Profile;
  readonly objectid: string;
  readonly className: string;
  /** Qualified names of the top-level properties with at least one value. */
  readonly properties: ReadonlySet<string>;
  /** Features it contains, as the change set would leave them; only parts are looked at. */
  readonly parts?: readonly FeaturePart[];
}

/** A contained feature: through which property, its class and its properties with values. */
export interface FeaturePart {
  readonly objectid: string;
  readonly className: string;
  /** The containing property, e.g. `bldg:buildingPart`. */
  readonly via: string;
  readonly properties: ReadonlySet<string>;
}

/**
 * Every property the profile requires of the feature's class, or of a class it inherits
 * from, has a value: on the feature, or on every one of its parts of the same kind (a
 * building's parts for its roof type, `partProperties`), as data that records it per part
 * does. A part without it is reported on the part (docs/architecture/validation.md,
 * "Completeness profiles").
 */
export const requiredProperty: Rule<FeatureSubject, Record<string, never>> = {
  id: "completeness.required-property",
  version: 2,
  category: "completeness",
  severity: "warning",
  title: "Required property is missing",
  defaults: {},
  check(subject) {
    const { registry, profile } = subject;
    const required = new Set(
      profile.required
        .filter((r) => isSubclass(registry, subject.className, r.class))
        .flatMap((r) => r.properties),
    );
    const findings: Finding[] = [];
    const missing = (objectid: string, property: string, message: string) =>
      findings.push({
        ruleId: this.id,
        ruleVersion: this.version,
        severity: this.severity,
        objectid,
        message,
        details: { property, profile: `${profile.id}@${profile.version}` },
      });
    const what = label(subject.className).toLowerCase();
    for (const property of required) {
      if (subject.properties.has(property)) continue;
      const via = new Set(partProperties(registry, subject.className, property));
      const parts = (subject.parts ?? []).filter((p) => via.has(p.via));
      if (parts.length === 0) {
        missing(
          subject.objectid,
          property,
          `${label(property)} is missing: the profile “${profile.title}” asks for it on every ${what}. Add it in the inspector.`,
        );
        continue;
      }
      for (const part of parts.filter((p) => !p.properties.has(property))) {
        missing(
          part.objectid,
          property,
          `${label(property)} is missing on this ${label(part.className).toLowerCase()}: the profile “${profile.title}” asks for it on every ${what}, on the ${what} or on each of its parts. Add it in the inspector.`,
        );
      }
    }
    return findings;
  },
};

/** Every property through which parts may stand in for a requirement of the profile. */
export function profilePartProperties(registry: Registry, profile: Profile): readonly string[] {
  const names = new Set<string>();
  for (const requirement of profile.required) {
    for (const className of registry.classes.keys()) {
      if (!isSubclass(registry, className, requirement.class)) continue;
      for (const property of requirement.properties) {
        for (const via of partProperties(registry, className, property)) names.add(via);
      }
    }
  }
  return [...names];
}
