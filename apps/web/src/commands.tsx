/**
 * Every action as a command (docs/ux/guidelines.md, interaction rule 6): parts of the UI
 * publish what they can do now; the command bar lists them, the help lists their keys, and
 * single-key shortcuts run them anywhere except where you type.
 */
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { IconName } from "./icons.tsx";

/** The groups of the selection's context menu, in their order (docs/ux/guidelines.md). */
export const MENU_PLACES = ["tools", "view", "inspect", "remove"] as const;
export type MenuPlace = (typeof MENU_PLACES)[number];

/** A command's place in the selection's context menu, and its short name there. */
export interface MenuEntry {
  readonly place: MenuPlace;
  /** Short, since the menu's heading already names what it acts on: "Split", "Frame". */
  readonly label: string;
}

export interface Command {
  readonly name: string;
  /** `KeyboardEvent.key` of its single-key shortcut, lower case for letters. */
  readonly key?: string | undefined;
  readonly also?: readonly string[] | undefined;
  /** How a shortcut with modifiers reads, e.g. "⌘K"; handled by its owner. */
  readonly chord?: string | undefined;
  readonly run: () => void;
  /** Why the command cannot run now; undefined when it can. */
  readonly unavailable?: string | undefined;
  /** Where the selection's context menu lists it; undefined when it has no place there. */
  readonly menu?: MenuEntry | undefined;
  readonly icon?: IconName | undefined;
}

interface Registry {
  readonly publish: (source: string, commands: readonly Command[] | undefined) => void;
  readonly all: () => readonly Command[];
  /** Calls `listener` after each publish; returns how to stop. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Counts the publishes, so a reader knows when to read again. */
  readonly version: () => number;
}

/** A command asked for while it cannot run, and why; each refusal has its own number. */
export interface Refusal {
  readonly id: number;
  readonly name: string;
  readonly reason: string;
}

interface Refusals {
  readonly last: Refusal | undefined;
  readonly refuse: (command: Command) => void;
}

const RegistryContext = createContext<Registry | undefined>(undefined);
const RefusalContext = createContext<Refusals | undefined>(undefined);

export function CommandsProvider(props: { readonly children: ReactNode }) {
  const [last, setLast] = useState<Refusal>();
  const refusals = useRef(0);
  const refuse = useCallback((command: Command) => {
    if (command.unavailable === undefined) return;
    refusals.current += 1;
    setLast({ id: refusals.current, name: command.name, reason: command.unavailable });
  }, []);
  const refused = useMemo(() => ({ last, refuse }), [last, refuse]);
  const sources = useRef(new Map<string, readonly Command[]>());
  const listeners = useRef(new Set<() => void>());
  const published = useRef(0);
  const registry = useRef<Registry>({
    publish: (source, commands) => {
      if (commands === undefined) sources.current.delete(source);
      else sources.current.set(source, commands);
      published.current += 1;
      for (const listener of listeners.current) listener();
      // A key two commands share runs only the first: a programmer error, loud in the console.
      const clashes = sharedKeys([...sources.current.values()].flat());
      if (clashes.length > 0) console.error(`Shortcut keys used twice: ${clashes.join(", ")}`);
    },
    all: () => [...sources.current.values()].flat(),
    subscribe: (listener) => {
      listeners.current.add(listener);
      return () => listeners.current.delete(listener);
    },
    version: () => published.current,
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector("dialog[open]") !== null) return;
      if (typing(event.target)) {
        // A field with no Esc of its own lets go of the focus: the next Esc reaches the ladder.
        if (event.key === "Escape" && event.target instanceof HTMLElement) event.target.blur();
        return;
      }
      const command = commandFor(registry.current.all(), event.key);
      // Esc with nothing left to close stays quiet.
      if (command === undefined || (command.unavailable !== undefined && event.key === "Escape"))
        return;
      event.preventDefault();
      // A key that cannot act now still answers: the view says why.
      if (command.unavailable === undefined) command.run();
      else refuse(command);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [refuse]);
  return (
    <RegistryContext.Provider value={registry.current}>
      <RefusalContext.Provider value={refused}>{props.children}</RefusalContext.Provider>
    </RegistryContext.Provider>
  );
}

function useRefusals(): Refusals {
  const refusals = useContext(RefusalContext);
  if (refusals === undefined) throw new Error("commands need a CommandsProvider");
  return refusals;
}

/** The last command asked for while it could not run, to say why where the person looks. */
export function useLastRefusal(): Refusal | undefined {
  return useRefusals().last;
}

/** Reports a command asked for while it cannot run; one that can is left alone. */
export function useRefuse(): (command: Command) => void {
  return useRefusals().refuse;
}

function useRegistry(): Registry {
  const registry = useContext(RegistryContext);
  if (registry === undefined) throw new Error("commands need a CommandsProvider");
  return registry;
}

/** Publishes what `source` can do now; call it on every render with the current commands. */
export function usePublishCommands(source: string, commands: readonly Command[]) {
  const registry = useRegistry();
  useEffect(() => registry.publish(source, commands));
  useEffect(() => () => registry.publish(source, undefined), [registry, source]);
}

/** Every published command, read when called. */
export function useAllCommands(): () => readonly Command[] {
  return useRegistry().all;
}

/** Every published command, kept current: the caller renders again whenever one changes. */
export function useCurrentCommands(): readonly Command[] {
  const registry = useRegistry();
  useSyncExternalStore(registry.subscribe, registry.version);
  return registry.all();
}

/** The command a key press runs, if any; letters match in either case. */
export function commandFor(commands: readonly Command[], pressed: string): Command | undefined {
  const key = pressed.length === 1 ? pressed.toLowerCase() : pressed;
  return commands.find((c) => c.key === key || c.also?.includes(key));
}

/** The keys that more than one command claims. */
export function sharedKeys(commands: readonly Command[]): string[] {
  const keys = commands
    .flatMap((c) => [c.key, ...(c.also ?? [])])
    .filter((k): k is string => k !== undefined);
  return [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
}

/** The commands whose name holds every word of `query`, in their order. */
export function matching(commands: readonly Command[], query: string): Command[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== "");
  return commands.filter((c) => words.every((w) => c.name.toLowerCase().includes(w)));
}

/** How a command's shortcut reads in the UI: "B", "?", "⌘K"; undefined when it has none. */
export const shortcutLabel = (command: Pick<Command, "key" | "chord">) =>
  command.chord ??
  (command.key === undefined
    ? undefined
    : command.key.length === 1
      ? command.key.toUpperCase()
      : command.key);

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !["button", "checkbox", "radio", "submit", "reset", "file"].includes(target.type);
  }
  return target.isContentEditable;
}
