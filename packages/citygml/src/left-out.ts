import type { LeftOut } from "@epsq/core";

/** What of a file is not kept, counted: the same content for the same reason is one entry. */
export interface LeftOutList {
  /** `objectid` is the feature it is on, unset for the file's own content. */
  add(what: string, why: string, objectid?: string): void;
  all(): readonly LeftOut[];
}

export function leftOutList(): LeftOutList {
  const entries = new Map<string, LeftOut>();
  return {
    add(what, why, objectid) {
      const key = JSON.stringify([what, why]);
      const earlier = entries.get(key);
      entries.set(
        key,
        earlier === undefined
          ? { what, why, count: 1, ...(objectid === undefined ? {} : { objectid }) }
          : { ...earlier, count: earlier.count + 1 },
      );
    },
    all: () => [...entries.values()],
  };
}
