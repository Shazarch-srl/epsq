/**
 * Completeness profiles (docs/architecture/validation.md, ADR-0013): what a project asks of
 * its model beyond the schema. A profile is project data, read from a file; this module only
 * checks it against the registry, so it can name classes and properties without code doing so
 * (ADR-0002).
 */
import { err, ok, type Result } from "@epsq/core";
import { effectiveProperties, isSubclass, type Registry } from "@epsq/schema";

/** Properties every current feature of a class, or of a subclass, must have. */
export interface Requirement {
  readonly class: string;
  readonly properties: readonly string[];
}

export interface Profile {
  readonly id: string;
  /** Bump when the requirements change: findings record `id@version`. */
  readonly version: number;
  readonly title: string;
  readonly required: readonly Requirement[];
  /**
   * The code list (a registered CODELIST url) a property's codes come from when they carry no
   * code space, as AdV data does (docs/architecture/schema-registry.md, "Code spaces").
   */
  readonly codeLists: Readonly<Record<string, string>>;
  /** Rules whose findings block a commit even when they are warnings. */
  readonly blocking: readonly string[];
}

/** No requirements: what applies when a project has no profile. */
export const NO_PROFILE: Profile = {
  id: "none",
  version: 0,
  title: "No profile",
  required: [],
  codeLists: {},
  blocking: [],
};

/** The properties `profile` requires of a feature of `className`: its own and its ancestors'. */
export function requiredOf(
  profile: Profile,
  registry: Registry,
  className: string,
): ReadonlySet<string> {
  return new Set(
    profile.required
      .filter((r) => isSubclass(registry, className, r.class))
      .flatMap((r) => r.properties),
  );
}

/** A profile as read from JSON, checked against the registry; every problem is returned. */
export function parseProfile(value: unknown, registry: Registry): Result<Profile, string[]> {
  if (!isRecord(value)) return err(["A profile is a JSON object."]);
  const problems: string[] = [];
  const { id, version, title, required = [], codeLists = {}, blocking = [] } = value;
  if (typeof id !== "string" || id === "") problems.push("id must be a non-empty string.");
  if (!Number.isInteger(version) || (version as number) < 1) {
    problems.push("version must be a whole number from 1.");
  }
  if (typeof title !== "string" || title === "") problems.push("title must be a non-empty string.");

  const requirements: Requirement[] = [];
  if (!Array.isArray(required)) problems.push("required must be a list.");
  else {
    for (const r of required as unknown[]) {
      if (!isRecord(r) || typeof r.class !== "string" || !isStringList(r.properties)) {
        problems.push("Each requirement has a class and a list of properties.");
        continue;
      }
      const declared = effectiveProperties(registry, r.class);
      if (declared === undefined) {
        problems.push(`required: ${r.class} is not a registered class.`);
        continue;
      }
      const names = new Set(declared.map((p) => `${p.namespace}:${p.name}`));
      for (const p of r.properties) {
        if (!names.has(p)) problems.push(`required: ${r.class} has no property ${p}.`);
      }
      requirements.push({ class: r.class, properties: r.properties });
    }
  }

  const lists: Record<string, string> = {};
  if (!isRecord(codeLists)) problems.push("codeLists maps property names to code list URLs.");
  else {
    for (const [property, url] of Object.entries(codeLists)) {
      if (typeof url !== "string" || !registry.codelists.has(url)) {
        problems.push(`codeLists: ${String(url)} for ${property} is not a registered code list.`);
      } else lists[property] = url;
    }
  }

  if (!isStringList(blocking)) problems.push("blocking must be a list of rule ids.");

  if (problems.length > 0) return err(problems);
  return ok({
    id: id as string,
    version: version as number,
    title: title as string,
    required: requirements,
    codeLists: lists,
    blocking: blocking as string[],
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");
