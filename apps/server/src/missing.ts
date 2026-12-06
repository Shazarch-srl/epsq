/**
 * What the profile still asks of one feature, judged by validation's own rule: on the feature,
 * on its parts when they stand in for it, and, for a part, what its building asks of it.
 */

import type { MissingProperty } from "@epsq/core";
import { classesOf, partsAround, propertyNamesOf, type Queryable } from "@epsq/db";
import type { Registry } from "@epsq/schema";
import { type Profile, profilePartProperties, requiredProperty } from "@epsq/validation";

/** The required properties a current feature lacks, for its inspector. */
export async function missingOf(
  db: Queryable,
  registry: Registry,
  profile: Profile,
  objectid: string,
): Promise<MissingProperty[]> {
  if (profile.required.length === 0) return [];
  const partsOf = await partsAround(db, [objectid], profilePartProperties(registry, profile));
  const parts = [...partsOf.values()].flat();
  const around = [...new Set([objectid, ...partsOf.keys(), ...parts.map((p) => p.objectid)])];
  const classOf = await classesOf(db, around);
  const propertiesOf = await propertyNamesOf(db, around);
  const has = (id: string) => propertiesOf.get(id) ?? new Set<string>();

  const missing = new Map<string, MissingProperty>();
  // The feature itself, then the features containing it: a part answers for its building.
  for (const owner of [objectid, ...[...partsOf.keys()].filter((k) => k !== objectid)]) {
    const className = classOf.get(owner);
    if (className === undefined) continue;
    const ownParts = (partsOf.get(owner) ?? []).map((p) => ({ ...p, properties: has(p.objectid) }));
    const findings = requiredProperty.check(
      { registry, profile, objectid: owner, className, properties: has(owner), parts: ownParts },
      {},
    );
    for (const finding of findings) {
      const property = String(finding.details.property);
      if (finding.objectid === objectid) {
        missing.set(property, { property });
      } else if (owner === objectid) {
        const lacking = ownParts.filter((p) => p.objectid === finding.objectid);
        const before = missing.get(property)?.parts?.lacking ?? [];
        const of = ownParts.filter((p) => p.via === lacking[0]?.via).length;
        missing.set(property, {
          property,
          parts: {
            lacking: [
              ...before,
              ...lacking.map(({ id, objectid, className }) => ({ id, objectid, className })),
            ],
            of,
          },
        });
      }
    }
  }
  return [...missing.values()];
}
