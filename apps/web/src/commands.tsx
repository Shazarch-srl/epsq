/**
 * Every action as a command (docs/ux/guidelines.md, interaction rule 6): parts of the UI
 * publish what they can do now; the command bar lists them, the help lists their keys, and
 * single-key shortcuts run them anywhere except where you type.
 */
import { createContext, type ReactNode, useContext, useEffect, useRef } from "react";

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
}

interface Registry {
  readonly publish: (source: string, commands: readonly Command[] | undefined) => void;
  readonly all: () => readonly Command[];
}

const RegistryContext = createContext<Registry | undefined>(undefined);

export function CommandsProvider(props: { readonly children: ReactNode }) {
  const sources = useRef(new Map<string, readonly Command[]>());
  const registry = useRef<Registry>({
    publish: (source, commands) => {
      if (commands === undefined) sources.current.delete(source);
      else sources.current.set(source, commands);
      // A key two commands share runs only the first: a programmer error, loud in the console.
      const clashes = sharedKeys([...sources.current.values()].flat());
      if (clashes.length > 0) console.error(`Shortcut keys used twice: ${clashes.join(", ")}`);
    },
    all: () => [...sources.current.values()].flat(),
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
      if (command === undefined || command.unavailable !== undefined) return;
      event.preventDefault();
      command.run();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <RegistryContext.Provider value={registry.current}>{props.children}</RegistryContext.Provider>
  );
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
