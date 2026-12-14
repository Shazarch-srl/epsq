/**
 * Current features a model proposes to end: removed (`remove-feature`), or replaced by a
 * feature of another construction class keeping its geometry and attributes (ADR-0028).
 */
import { classChange, err, ok } from "@epsq/core";
import { resolveClass, text } from "../tool.ts";
import type { ProposalKind } from "./kind.ts";

/** `classChanges`: a construction given another construction class. */
export const CLASS_CHANGES: ProposalKind = {
  key: "classChanges",
  schema: {
    type: "array",
    description:
      "Give a current construction (a building, a bridge, a tunnel, another construction) " +
      "another construction class: it ends and a new feature of that class takes its " +
      "geometry and the attributes the class has; schema lists the classes it can become.",
    items: {
      type: "object",
      required: ["objectid", "class"],
      properties: {
        objectid: { type: "string" },
        class: { type: "string", description: "The new class, qualified or local." },
        newObjectid: {
          type: "string",
          description: "The new feature's; a new one when not given.",
        },
      },
    },
  },
  async propose(item, deps) {
    const objectid = text(item.objectid);
    const found = await deps.current(objectid);
    if (found === undefined) return err(`${objectid} is not a current feature.`);
    const className = resolveClass(deps.store.registry, item.class);
    if (className === undefined) return err(`${text(item.class)} is not a registered class.`);
    const source = await deps.store.classChangeSource(found.id);
    if (source === undefined) return err(`${objectid} is not a current feature.`);
    const change = classChange(deps.store.registry, source, className);
    if (!change.ok) return err(change.error);
    return ok([
      {
        name: "change-feature-class",
        params: {
          objectid,
          baseVersion: found.id,
          className,
          newObjectid: text(item.newObjectid) || `epsq-${deps.newId()}`,
          dropped: change.value.dropped,
        },
      },
    ]);
  },
};

/** `removals`: current features ended, with all they contain. */
export const REMOVALS: ProposalKind = {
  key: "removals",
  schema: {
    type: "array",
    description:
      "Remove current features: each ends with what it contains, and stays in the history. " +
      "Only when the person asks for it.",
    items: {
      type: "object",
      required: ["objectid"],
      properties: { objectid: { type: "string" } },
    },
  },
  async propose(item, deps) {
    const objectid = text(item.objectid);
    const found = await deps.current(objectid);
    if (found === undefined) return err(`${objectid} is not a current feature.`);
    return ok([{ name: "remove-feature", params: { objectid, baseVersion: found.id } }]);
  },
};
