/**
 * Property edits a model proposes: values set with where their source states them
 * (ADR-0035), or taken back to the committed ones.
 */
import { err, ok, parseOperation } from "@epsq/core";
import { text } from "../tool.ts";
import type { ProposalKind } from "./kind.ts";

/** `operations`: set-property and revert-property, parsed as the change set will take them. */
export const PROPERTY_EDITS: ProposalKind = {
  key: "operations",
  schema: {
    type: "array",
    description:
      "Property edits. Set a value only where the source states it, and say where in " +
      "evidence; leave out the features it says nothing about.",
    items: {
      type: "object",
      required: ["name", "params"],
      properties: {
        name: { enum: ["set-property", "revert-property"] },
        params: {
          type: "object",
          description:
            "set-property: {objectids, property, values: [{type, value, qualifiers?}], " +
            "evidence}, where evidence says where the source states these values for " +
            "these features (a record, a page, a passage), one operation per place; " +
            "revert-property: {objectids, property}.",
        },
      },
    },
  },
  async propose(item) {
    const name = text(item.name);
    if (name !== "set-property" && name !== "revert-property") {
      return err("use set-property or revert-property.");
    }
    const parsed = parseOperation(name, item.params);
    if (!parsed.ok) {
      return err(
        parsed.error.code === "invalid-params" ? parsed.error.message : "unknown operation",
      );
    }
    if (parsed.value.name === "set-property" && parsed.value.params.evidence === undefined) {
      return err(
        "give evidence, where the source states these values. Leave out the features it " +
          "says nothing about.",
      );
    }
    return ok([{ name, params: parsed.value.params }]);
  },
};
