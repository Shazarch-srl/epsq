/**
 * Every kind of change `propose` takes (ADR-0036), in the order its operations are appended,
 * and the reading of a call's arguments into domain operations.
 */
import { err, ok, parseOperation, type Result } from "@epsq/core";
import { isRecord, list } from "../tool.ts";
import { BUILDINGS } from "./buildings.ts";
import { AREAS, OBJECTS, TREES } from "./features.ts";
import { GROUP_MEMBERS, GROUPS } from "./groups.ts";
import type { Proposal, ProposalDeps, ProposalKind } from "./kind.ts";
import { CLASS_CHANGES, REMOVALS } from "./lifecycle.ts";
import { WALL_OPENINGS } from "./openings.ts";
import { PARTS } from "./parts.ts";
import { PROPERTY_EDITS } from "./properties.ts";
import { MERGES, ROOFS, SPLITS, SURFACE_CLASS_CHANGES } from "./reshapes.ts";
import { TEXTURES } from "./textures.ts";

/** The kinds, each a list argument of `propose`. */
export const CATALOGUE: readonly ProposalKind[] = [
  PROPERTY_EDITS,
  BUILDINGS,
  AREAS,
  TREES,
  OBJECTS,
  GROUPS,
  GROUP_MEMBERS,
  ROOFS,
  SPLITS,
  MERGES,
  SURFACE_CLASS_CHANGES,
  PARTS,
  WALL_OPENINGS,
  TEXTURES,
  CLASS_CHANGES,
  REMOVALS,
];

/** JSON schema properties of the kinds, by their argument. */
export const catalogueSchema = (): Record<string, object> =>
  Object.fromEntries(CATALOGUE.map((kind) => [kind.key, kind.schema]));

/**
 * The operations every item of every kind in `args` asks for, or what to fix in the first
 * item that cannot be made, named by its place (`buildings[2]: …`). Everything is read before
 * anything is written, so a mistake leaves no half-made draft behind.
 */
export async function proposedOperations(
  args: Readonly<Record<string, unknown>>,
  deps: ProposalDeps,
): Promise<Result<readonly Proposal[], string>> {
  const operations: Proposal[] = [];
  // Each item sees what the items before it drafted, as a tool sees the draft it adds to.
  const drafted = [...deps.drafted];
  for (const kind of CATALOGUE) {
    for (const [i, item] of list(args[kind.key]).entries()) {
      const made = await kind.propose(isRecord(item) ? item : {}, { ...deps, drafted });
      if (!made.ok) return err(`${kind.key}[${i}]: ${made.error}`);
      operations.push(...made.value);
      // Only well-formed ones: the journal's readers refuse others, which the draft refuses too.
      drafted.push(
        ...made.value.flatMap(({ name, params }) =>
          isRecord(params) && parseOperation(name, params).ok ? [{ name, params }] : [],
        ),
      );
    }
  }
  return ok(operations);
}
