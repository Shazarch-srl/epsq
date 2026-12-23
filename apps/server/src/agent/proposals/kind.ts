/**
 * What every kind of change `propose` takes shares (ADR-0036): the list it is given under,
 * that list's JSON schema, and how one item becomes domain operations. A new editing tool
 * reaches models as a new kind here, not as a new tool.
 */
import type { Operation, Result } from "@epsq/core";
import type { Editing } from "../../editing.ts";
import type { ReadStore } from "../../reads.ts";
import type { FacadeStore, Photo, StraightCopy, WallPhoto } from "../photos.ts";
import type { ReshapeDeps } from "../reshaping.ts";

/** What proposals read the model through, and where new objectids come from. */
export interface ProposalDeps extends ReshapeDeps {
  readonly store: ReadStore;
  readonly editing: Editing;
  /** The draft's operations so far, those of earlier items of the same call last. */
  readonly drafted: readonly Pick<Operation, "name" | "params">[];
  readonly facades?: FacadeStore;
  /** The photos the person gave with the request, in their order. */
  readonly photos: readonly Photo[];
}

/** A domain operation by name; its parameters are checked when the change set takes it. */
export interface Proposal {
  readonly name: string;
  readonly params: unknown;
  /** The photo it was read from, matched to its wall: kept there as a source of the draft. */
  readonly photo?: WallPhoto;
  /** The straightened photo it lays, stored once the draft holds the operation. */
  readonly straight?: StraightCopy;
  /** A recorded source it draws on, by id, which the draft cites too. */
  readonly source?: string;
}

/** One kind of change: a list argument of `propose`, each item made into operations. */
export interface ProposalKind {
  /** The argument holding the list, e.g. `buildings`. */
  readonly key: string;
  /** JSON schema of the list. */
  readonly schema: object;
  /** One item's operations, or what to fix in it. */
  propose(
    item: Readonly<Record<string, unknown>>,
    deps: ProposalDeps,
  ): Promise<Result<readonly Proposal[], string>>;
}

/** A point [x, y] in the database CRS, as the schemas describe it. */
export const POINT_SCHEMA = { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 };

/** A roof as the tools take it: its type and heights above the ground. */
export const ROOF_PROPERTIES = {
  roof: { enum: ["flat", "shed", "gable", "hip"] },
  eavesHeight: { type: "number", description: "Wall height above the ground." },
  ridgeHeight: { type: "number", description: "Ridge above the ground (not flat)." },
  ridgeAcross: {
    type: "boolean",
    description:
      "Gable: run the ridge across the footprint. Shed: slope along the longest wall instead " +
      "of away from it.",
  },
  slopeReversed: {
    type: "boolean",
    description:
      "Shed: slope the other way. With ridgeAcross, the low side goes on any of four sides.",
  },
};

/** The person's choice to join footprint corners closer than 1 cm, which the tools refuse. */
export const JOIN_SCHEMA = {
  type: "boolean",
  description:
    "Join footprint corners closer than 1 cm, each onto the one before it. Only when the " +
    "person agrees, after an error says corners are closer than 1 cm.",
};

/** Points [x, y] from a model's list, or undefined when one is not a pair of numbers. */
export function points(value: unknown): [number, number][] | undefined {
  const list: unknown[] = Array.isArray(value) ? value : [];
  const isPoint = (p: unknown): p is [number, number] =>
    Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n));
  return list.every(isPoint) ? list : undefined;
}

/** How a model's proposal made a feature, recorded with it as the editor's tools record theirs. */
export const generatorOf = (inputs: unknown) => ({ tool: "epsq propose", version: "1", inputs });
