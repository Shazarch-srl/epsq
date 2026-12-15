import { useSyncExternalStore } from "react";

/** The parts of the Changes tab the rest of the editor can lead to. */
export type ChangeSetSection = "findings" | "sources" | "review";

/** The section asked for last, with a number that grows with each request. */
let asked: { readonly section: ChangeSetSection; readonly n: number } | undefined;
const listeners = new Set<() => void>();

/**
 * Opens a section of the Changes tab, brings it into view and focuses it, once the tab is
 * drawn: the tab may be shown in the same moment.
 */
export function showChangeSetSection(section: ChangeSetSection) {
  requestAnimationFrame(() => {
    asked = { section, n: (asked?.n ?? 0) + 1 };
    for (const listener of listeners) listener();
  });
}

/** For each section, the number of the latest request to show it, for `Section`'s reveal. */
export function useSectionRequests(): (section: ChangeSetSection) => number | undefined {
  const latest = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => asked,
  );
  return (section) => (latest?.section === section ? latest.n : undefined);
}
