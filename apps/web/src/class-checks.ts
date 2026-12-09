/**
 * What the server's registry says a class allows, for the tools that depend on it: parts of
 * its own kind (ADR-0027) and another class (ADR-0028), whatever classes the model registers.
 */
import { useMemo } from "react";
import { useResource } from "./api.ts";

interface ClassView {
  readonly name: string;
  /** The class of its parts, when it contains parts of its own kind. */
  readonly part?: string;
  /** The classes a feature of it can take. */
  readonly becomes: readonly string[];
}

/** What the part tool asks for when the selection cannot take parts. */
export const PARTS_HINT = "Select one building, bridge or tunnel first";
/** Why a feature cannot change its class, when the inspector asks. */
const CLASS_HINT = "Only a construction takes the class of another construction";

/** Why the selected feature, of the class given, does not fit a tool; undefined when it does. */
type ClassCheck = (className: string | undefined) => string | undefined;

/**
 * The checks of the tools that depend on the class: the part tool's, met by a class that
 * contains parts of its own kind, and the class tool's on a whole feature, met by a class
 * that can become another. Each answers its hint when the class does not meet it.
 */
export function useClassChecks(): { readonly parts: ClassCheck; readonly changeClass: ClassCheck } {
  const classes = useResource<ClassView[]>("/registry/classes", "Loading class definitions");
  return useMemo(() => {
    if (classes?.status !== "ok") {
      const message =
        classes?.status === "error"
          ? `The class definitions could not be read: ${classes.message}`
          : "Loading class definitions";
      return { parts: () => message, changeClass: () => message };
    }
    const check = (allows: (view: ClassView) => boolean, hint: string): ClassCheck => {
      const allowed = new Set(classes.data.flatMap((c) => (allows(c) ? [c.name] : [])));
      return (className) => (className !== undefined && allowed.has(className) ? undefined : hint);
    };
    return {
      parts: check((c) => c.part !== undefined, PARTS_HINT),
      changeClass: check((c) => c.becomes.length > 0, CLASS_HINT),
    };
  }, [classes]);
}
