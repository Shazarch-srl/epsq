/**
 * Context menus (docs/ux/guidelines.md, "Context menus"): opened by a right click, Shift+F10
 * or the Menu key, they list commands that also live elsewhere, so nothing important is only
 * here. The WAI-ARIA menu pattern: arrows, Home and End move, Enter runs, Esc and Tab close,
 * and the focus goes back to where the menu was opened.
 */

import { classLabel } from "@epsq/schema";
import { type KeyboardEvent, type MouseEvent, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  type Command,
  commandFor,
  shortcutLabel,
  useCurrentCommands,
  useRefuse,
} from "./commands.tsx";
import { ClassTile } from "./face.tsx";
import { Icon } from "./icons.tsx";
import { selectionMenu } from "./selection-menu.ts";

/** What the menu acts on: a feature or a class, named first in the menu. */
export interface MenuHeading {
  /** The class it is, or is about; its face and plain name head the menu. */
  readonly className?: string | undefined;
  readonly title: string;
  /** A second line, such as the plain name of the class. */
  readonly detail?: string | undefined;
}

/** Where a menu opens, and what has the focus back when it closes. */
export interface MenuOpening {
  /** Client px. */
  readonly x: number;
  readonly y: number;
  readonly opener: HTMLElement;
  /** The menu stays inside it, such as the 3D view; inside the window when there is none. */
  readonly within?: Element | null | undefined;
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** How the selection's menu names one feature: by name, else identifier, and its class. */
export const featureHeading = (feature: {
  readonly className: string;
  readonly objectid: string;
  readonly name?: string | undefined;
}): MenuHeading => ({
  className: feature.className,
  title: feature.name ?? feature.objectid,
  detail: classLabel(feature.className),
});

/** How the selection's menu names several features selected together. */
export const groupHeading = (count: number): MenuHeading => ({
  title: `${count.toLocaleString()} selected features`,
});

/** Shift+F10 or the Menu key: the keyboard's right click. */
export const isMenuKey = (event: { readonly key: string; readonly shiftKey: boolean }) =>
  event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");

/** Where a menu opens: at the pointer for a right click, under the element for a key. */
export function menuOpening(
  event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>,
): MenuOpening {
  const opener = event.currentTarget;
  if ("clientX" in event) return { x: event.clientX, y: event.clientY, opener };
  const { left, bottom } = opener.getBoundingClientRect();
  return { x: left + 16, y: bottom, opener };
}

/**
 * Where a menu of `size` goes for a point: below and right of it, flipped to the other side
 * of the point where it would leave `bounds` and fits there, and then kept inside them.
 * Returns its corner.
 */
export function placeMenu(
  at: { readonly x: number; readonly y: number },
  size: { readonly width: number; readonly height: number },
  bounds: Box,
): { readonly left: number; readonly top: number } {
  const flips = (from: number, length: number, start: number, end: number) =>
    from + length > end && from - length >= start ? from - length : from;
  const left = flips(at.x, size.width, bounds.left, bounds.right);
  const top = flips(at.y, size.height, bounds.top, bounds.bottom);
  return {
    left: Math.max(bounds.left, Math.min(left, bounds.right - size.width)),
    top: Math.max(bounds.top, Math.min(top, bounds.bottom - size.height)),
  };
}

/** The selection's context menu: the published commands that have a place in it, kept current. */
export function SelectionMenu(props: {
  readonly heading: MenuHeading;
  readonly opening: MenuOpening;
  readonly onClose: () => void;
}) {
  return <ContextMenu {...props} groups={selectionMenu(useCurrentCommands())} />;
}

/** A context menu: its heading, then groups of commands; unavailable ones dimmed with why. */
export function ContextMenu(props: {
  readonly heading: MenuHeading;
  readonly groups: readonly (readonly Command[])[];
  readonly opening: MenuOpening;
  readonly onClose: () => void;
}) {
  const { heading, groups, opening, onClose } = props;
  const menu = useRef<HTMLDivElement>(null);
  const refuse = useRefuse();
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  // biome-ignore lint/correctness/useExhaustiveDependencies: the first item takes the focus once, as the menu opens.
  useEffect(() => {
    (items()[0] ?? menu.current)?.focus();
  }, []);
  useEffect(() => {
    // A press, a wheel, a resize or leaving the window elsewhere closes the menu where it is.
    const away = (event: Event) => {
      if (!(event.target instanceof Node) || !menu.current?.contains(event.target)) onClose();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("wheel", away, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("wheel", away, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);
  // Placed before it is painted, again whenever its items change its size.
  useLayoutEffect(() => {
    const element = menu.current;
    if (element === null) return;
    const bounds = opening.within?.getBoundingClientRect() ?? {
      left: 0,
      top: 0,
      right: window.innerWidth,
      bottom: window.innerHeight,
    };
    const size = { width: element.offsetWidth, height: element.offsetHeight };
    const { left, top } = placeMenu(opening, size, bounds);
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    // An item that went away with the focus hands it back to the menu.
    if (document.activeElement === document.body) (items()[0] ?? element).focus();
  });

  const dismiss = () => {
    onClose();
    opening.opener.focus({ preventScroll: true });
  };
  /** An unavailable command says why again and leaves the menu open. */
  const choose = (command: Command) => {
    if (command.unavailable !== undefined) return refuse(command);
    dismiss();
    command.run();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = moveTo(event.key, at, all.length);
    if (to !== undefined) {
      event.preventDefault();
      all[to]?.focus();
    } else if (event.key === "Escape" || event.key === "Tab" || isMenuKey(event)) {
      // Handled here, so the Esc ladder does not also clear the selection.
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (!event.metaKey && !event.ctrlKey && !event.altKey) {
      // A command's own key runs it from the menu too.
      const command = commandFor(groups.flat(), event.key);
      if (command === undefined) return;
      event.preventDefault();
      choose(command);
    }
  };

  return createPortal(
    <div
      ref={menu}
      className="tool-menu context-menu"
      role="menu"
      aria-label={heading.title}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="context-menu-heading" aria-hidden="true">
        {heading.className !== undefined && <ClassTile className={heading.className} size="sm" />}
        <span className="context-menu-names">
          <span className="context-menu-title">{heading.title}</span>
          {heading.detail !== undefined && (
            <span className="context-menu-detail">{heading.detail}</span>
          )}
        </span>
      </div>
      {/* One flat list keyed by command, so items that arrive later never move the focus. */}
      {groups.map((group) => [
        <hr key={`before ${group[0]?.name}`} className="context-menu-divider" />,
        ...group.map((command) => (
          <button
            key={command.name}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="tool-menu-item context-menu-item"
            aria-disabled={command.unavailable !== undefined || undefined}
            aria-keyshortcuts={shortcutLabel(command)}
            title={command.unavailable ?? command.name}
            onMouseDown={(event) => {
              // An item that cannot act keeps the focus in the menu.
              if (command.unavailable !== undefined) event.preventDefault();
            }}
            onClick={() => choose(command)}
          >
            {command.icon === undefined ? (
              <span className="context-menu-no-icon" />
            ) : (
              <Icon name={command.icon} size={16} />
            )}
            <span>{command.menu?.label ?? command.name}</span>
            {shortcutLabel(command) !== undefined && (
              <kbd className="shortcut">{shortcutLabel(command)}</kbd>
            )}
            {command.unavailable !== undefined && (
              <span className="visually-hidden">. {command.unavailable}</span>
            )}
          </button>
        )),
      ])}
    </div>,
    document.body,
  );
}

/** Where arrows, Home and End move the focus among `count` items from `at` (−1: none). */
function moveTo(key: string, at: number, count: number): number | undefined {
  if (count === 0) return undefined;
  switch (key) {
    case "ArrowDown":
      return (at + 1) % count;
    case "ArrowUp":
      return at <= 0 ? count - 1 : at - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return undefined;
  }
}
