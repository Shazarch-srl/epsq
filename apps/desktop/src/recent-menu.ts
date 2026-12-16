/**
 * File › Open Recent: the saved projects, the most recently opened first as on the start screen,
 * so another one opens from the editor in one step. The open one is checked.
 */
import type { Result } from "@epsq/core";
import type { MenuItemConstructorOptions } from "electron";
import { type SavedProject, summaryOf } from "./projects.ts";

/** Projects the menu lists at most; the start screen lists them all. */
const LISTED = 10;

/**
 * The submenu's items for the saved list, or one that says it cannot be read; `choose` is told
 * the project chosen.
 */
export function recentMenu(
  saved: Result<readonly SavedProject[], string>,
  openId: string | undefined,
  choose: (id: string) => void,
): MenuItemConstructorOptions[] {
  if (!saved.ok) return [{ label: "Projects could not be read: see Open…", enabled: false }];
  if (saved.value.length === 0) return [{ label: "No projects yet", enabled: false }];
  return saved.value.slice(0, LISTED).map((project) => ({
    label: project.name,
    sublabel: summaryOf(project).where,
    type: "checkbox",
    checked: project.id === openId,
    click: () => choose(project.id),
  }));
}
