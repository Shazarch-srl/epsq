/**
 * The context menu of the selection (docs/ux/guidelines.md, "Context menus"): a shortcut to
 * commands that live elsewhere, derived from what they publish, never a list per class.
 */
import { type Command, MENU_PLACES } from "./commands.tsx";

/** The tools that act on the selection, as the tool bar names their places. */
export type SelectionTool = "roof" | "split" | "part" | "openings" | "merge" | "group";

/** What the registry says the selected classes are, for the tools that depend on it. */
export interface ClassKinds {
  /** A construction with parts of its own kind, such as a building, bridge or tunnel. */
  readonly construction: (className: string) => boolean;
  /** A boundary surface, which can hold windows and doors. */
  readonly surface: (className: string) => boolean;
}

/**
 * The tools of the selection that apply to it, given the classes of the selected features:
 * every tool for one construction (merge and group then say they need more), windows and
 * doors for one surface, merge and group for several constructions, group for several
 * features of any class, none otherwise. Whether a tool can run now is its own `unavailable`.
 */
export function toolsFor(
  classes: readonly string[],
  kinds: ClassKinds,
): ReadonlySet<SelectionTool> {
  const [only, ...others] = classes;
  if (only === undefined) return new Set();
  if (others.length === 0) {
    if (kinds.construction(only)) {
      return new Set(["roof", "split", "part", "openings", "merge", "group"]);
    }
    return new Set(kinds.surface(only) ? ["openings"] : []);
  }
  return new Set(classes.every(kinds.construction) ? ["merge", "group"] : ["group"]);
}

/** The commands with a place in the selection's context menu, in its groups and their order. */
export function selectionMenu(commands: readonly Command[]): Command[][] {
  return MENU_PLACES.map((place) => commands.filter((c) => c.menu?.place === place)).filter(
    (group) => group.length > 0,
  );
}
