/**
 * `check` (docs/architecture/llm-tools.md): what the completeness profile and the geometry
 * rules find, in the whole model, in features named by objectid, or in the geometry of the
 * features a query finds.
 */
import type { FeatureQuery } from "@epsq/core";
import { label } from "@epsq/schema";
import { givenArgs, QUERY_PROPERTIES, readQuery } from "../query-args.ts";
import { fail, list, ok, type Tool, type ToolDeps } from "../tool.ts";

/** The most features checked in full in one call: each geometry is read and checked on its own. */
const CHECKED = 20;
/** The most features whose geometry one call checks for a query. */
const SWEPT = 1000;
/** Geometries read and checked at once in a sweep, so one call does not take the whole pool. */
const AT_ONCE = 4;

/** `check`: completeness of the model, or completeness and geometry of features. Read-only. */
export function checkTool(deps: ToolDeps): Tool {
  return {
    name: "check",
    title: "Check the model",
    description:
      "Without arguments: for each property the completeness profile requires of a class, " +
      "how many current features of the class there are and how many lack it, and for each " +
      "property it binds to a code list, how many have a code outside it. With objectids " +
      `alone (at most ${CHECKED}): for each feature, the required properties it lacks and ` +
      "what the geometry rules find in its geometry as stored (planarity, closed solids, " +
      "orientation, standing on the terrain). With a query (class, where, bbox… as for find): " +
      `the geometry of the first ${SWEPT} features it finds, answering how many were checked ` +
      "and the objectids of those with findings, each with its findings counted by rule; " +
      "select them with select. To list the features without a property, use find with " +
      '{"op": "missing"}. Read-only.',
    inputSchema: {
      type: "object",
      properties: QUERY_PROPERTIES,
      additionalProperties: false,
    },
    access: "read",
    async call(given) {
      const args = givenArgs(given);
      if (Object.keys(args).length === 0) return ok(await modelCheck(deps));
      const objectids = list(args.objectids);
      if (Object.keys(args).length === 1 && objectids.length > 0 && objectids.length <= CHECKED) {
        if (!objectids.every((o) => typeof o === "string")) return fail("objectids are strings.");
        return ok(await featureCheck(deps, objectids));
      }
      const query = readQuery(args, deps.store.registry);
      if (!query.ok) return fail(query.error);
      return ok(await geometrySweep(deps, query.value));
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

/** The geometry of the first features `query` finds: those with findings, counted by rule. */
async function geometrySweep({ store }: ToolDeps, query: FeatureQuery) {
  const found = await store.findFeatures(query, { limit: SWEPT, offset: 0, names: false });
  const objectids = found.features.map((f) => f.objectid);
  const flagged: { objectid: string; findings: Record<string, number> }[] = [];
  for (let i = 0; i < objectids.length; i += AT_ONCE) {
    const checked = await Promise.all(
      objectids.slice(i, i + AT_ONCE).map(async (objectid) => ({
        objectid,
        geometry: await store.checkGeometry(objectid),
      })),
    );
    for (const { objectid, geometry } of checked) {
      if (geometry === undefined || geometry.findings.length === 0) continue;
      const findings: Record<string, number> = {};
      for (const f of geometry.findings) findings[f.ruleId] = (findings[f.ruleId] ?? 0) + 1;
      flagged.push({ objectid, findings });
    }
  }
  return {
    query,
    found: found.total,
    checked: objectids.length,
    ...(found.total > objectids.length
      ? { rest: `Only the first ${SWEPT} were checked: narrow the query, e.g. with bbox.` }
      : {}),
    withFindings: flagged.length,
    features: flagged,
  };
}
