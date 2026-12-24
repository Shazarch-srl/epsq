import { CITYGML_IMPORT, type CreateFeatureParams, type LeftOut, leftOutName } from "@epsq/core";
import type { Finding, Rule } from "../rule.ts";

/** Most features one finding names; the rest are counted. */
const NAMED = 20;

/**
 * What an imported file holds and the draft does not (ADR-0038): the import records it with each
 * feature it creates, and the review says it, once for each kind of content and reason. The file
 * stays the source, so the person decides whether the model does without: a warning.
 */
export const importLeftOut: Rule<readonly CreateFeatureParams[], Record<string, never>> = {
  id: "provenance.import-left-out",
  version: 1,
  category: "provenance",
  severity: "warning",
  title: "The imported file holds more than the draft",
  defaults: {},
  check(creations) {
    const kinds = new Map<string, { entry: LeftOut; count: number; features: string[] }>();
    const files = new Set<unknown>();
    for (const { feature, generator } of creations) {
      if (generator?.tool !== CITYGML_IMPORT.tool) continue;
      const { file, leftOut, fileLeftOut } = generator.inputs;
      const add = (entry: LeftOut, objectid?: string) => {
        const key = JSON.stringify([entry.what, entry.why]);
        const kind = kinds.get(key) ?? { entry, count: 0, features: [] };
        kind.count += entry.count;
        if (objectid !== undefined) kind.features.push(objectid);
        kinds.set(key, kind);
      };
      for (const entry of leftOut as readonly LeftOut[]) add(entry, feature.objectid);
      // Each creation of one file repeats what the file holds beside its features.
      if (!files.has(file)) for (const entry of fileLeftOut as readonly LeftOut[]) add(entry);
      files.add(file);
    }
    return [...kinds.values()].map(({ entry, count, features }): Finding => {
      const [only] = features;
      const where =
        features.length === 0
          ? "in the file"
          : features.length === 1
            ? `on ${only}`
            : `on ${features.length} features`;
      return {
        ruleId: this.id,
        ruleVersion: this.version,
        severity: this.severity,
        ...(features.length === 1 && only !== undefined ? { objectid: only } : {}),
        message: `${leftOutName(entry)} (${count.toLocaleString("en")}) ${where} is not imported as it is: ${entry.why}. Add what the model needs by hand, or accept it with a reason.`,
        details: { what: entry.what, why: entry.why, count, features: features.slice(0, NAMED) },
      };
    });
  },
};
