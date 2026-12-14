/**
 * `check` (docs/architecture/llm-tools.md): what the completeness profile and the geometry
 * rules find, in the whole model or in features named by objectid.
 */
import { label } from "@epsq/schema";
import { fail, list, ok, type Tool, type ToolDeps } from "../tool.ts";

/** The most features one call checks: each geometry is read and checked on its own. */
const CHECKED = 20;

/** `check`: completeness of the model, or completeness and geometry of features. Read-only. */
export function checkTool(deps: ToolDeps): Tool {
  return {
    name: "check",
    title: "Check the model",
    description:
      "Without objectids: for each property the completeness profile requires of a class, " +
      "how many current features of the class there are and how many lack it, and for each " +
      "property it binds to a code list, how many have a code outside it. With objectids (at " +
      `most ${CHECKED}, from find): for each feature, the required properties it lacks and ` +
      "what the geometry rules find in its geometry as stored (planarity, closed solids, " +
      "orientation, standing on the terrain). To list the features without a property, use " +
      'find with {"op": "missing"}. Read-only.',
    inputSchema: {
      type: "object",
      properties: {
        objectids: {
          type: "array",
          items: { type: "string" },
          maxItems: CHECKED,
          description: "Features to check; the whole model's completeness without them.",
        },
      },
      additionalProperties: false,
    },
    access: "read",
    async call(args) {
      const objectids = list(args.objectids);
      if (objectids.length === 0) return ok(await modelCheck(deps));
      if (objectids.length > CHECKED || !objectids.every((o) => typeof o === "string")) {
        return fail(`objectids lists at most ${CHECKED} objectids.`);
      }
      return ok(await featureCheck(deps, objectids));
    },
  };
}

/** The completeness of the whole model, by class and property. */
async function modelCheck({ store }: ToolDeps) {
  const [completeness, codeLists] = await Promise.all([store.completeness(), store.outsideLists()]);
  return {
    profile: store.profile.title,
    required: completeness.map((r) => ({
      class: r.className,
      label: label(r.className),
      property: r.property,
      features: r.features,
      missing: r.missing,
    })),
    codeLists: codeLists.map((c) => ({
      class: c.className,
      property: c.property,
      list: c.list,
      features: c.features,
      outside: c.outside,
    })),
  };
}

/** For each feature, the required properties it lacks and its geometry's findings. */
async function featureCheck({ store }: ToolDeps, objectids: readonly string[]) {
  const completeness = await store.completeness(objectids);
  const features = [];
  // One at a time: each reads a whole geometry tree.
  for (const objectid of objectids) {
    const geometry = await store.checkGeometry(objectid);
    if (geometry === undefined) {
      features.push({ objectid, error: "There is no current feature with this objectid." });
      continue;
    }
    features.push({
      objectid,
      missing: completeness.filter((r) => r.objectids?.includes(objectid)).map((r) => r.property),
      geometry: {
        polygons: geometry.polygons,
        findings: geometry.findings.map((f) => ({
          rule: f.ruleId,
          severity: f.severity,
          message: f.message,
          ...(f.objectid === undefined ? {} : { objectid: f.objectid }),
        })),
      },
    });
  }
  return { profile: store.profile.title, features };
}
