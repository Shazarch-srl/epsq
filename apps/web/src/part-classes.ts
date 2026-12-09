/**
 * Which classes contain parts of their own kind, as the server's registry reads them
 * (ADR-0027): a building, a bridge, a tunnel, whatever the model registers.
 */
import { useMemo } from "react";
import { useResource } from "./api.ts";

interface ClassParts {
  readonly name: string;
  /** The class of its parts, when it contains parts of its own kind. */
  readonly part?: string;
}

/** What the part tool asks for when the selection cannot take parts. */
export const PARTS_HINT = "Select one building, bridge or tunnel first";

/**
 * A check for the part tool: why the selected feature, of the class given, cannot take parts
 * (the hint when nothing is selected), or undefined when its class contains parts of its own
 * kind.
 */
export function usePartsRefusal(): (className: string | undefined) => string | undefined {
  const classes = useResource<ClassParts[]>("/registry/classes", "Loading class definitions");
  return useMemo(() => {
    if (classes?.status === "error") {
      const message = `The class definitions could not be read: ${classes.message}`;
      return () => message;
    }
    if (classes?.status !== "ok") return () => "Loading class definitions";
    const wholes = new Set(classes.data.flatMap((c) => (c.part === undefined ? [] : [c.name])));
    return (className: string | undefined) =>
      className !== undefined && wholes.has(className) ? undefined : PARTS_HINT;
  }, [classes]);
}
