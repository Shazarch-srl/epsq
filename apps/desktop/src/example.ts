/**
 * The example EPSq Desktop ships (ADR-0033): the Berlin Mitte case as a local project of its
 * own, with its model, terrain, map layers and guide. The code lists its codes come from are
 * not shipped, as their terms are not established: they are read from their publisher when the
 * example is made. Without them it opens all the same, showing the bare codes.
 */
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { err, ok, type Result } from "@epsq/core";
import type { CodelistInput } from "@epsq/db";
import { parseDictionary } from "@epsq/schema";
import type { Outcome } from "../../web/src/desktop-types.ts";
import { record, text } from "./bridge-input.ts";
import { type ActionDeps, prepareAndOpen, readyInstance } from "./project-actions.ts";
import { localProject, type SavedProject } from "./projects.ts";

/** What making the example works with. */
export interface ExampleDeps extends Pick<ActionDeps, "store" | "opener" | "localState"> {
  /** The example's folder (scripts/bundle.ts); absent where this build ships none. */
  readonly example?: string;
  /** Downloads a code list; rejects when it cannot be reached. */
  readonly download: (url: string) => Promise<Uint8Array>;
}

/** The Berlin tile's CRS, which its rows are stored in. */
const SRID = 25833;

/** A code list of the case's `code-lists.json`: where it is published, and which file it is. */
interface PublishedList {
  readonly url: string;
  readonly type: string;
  readonly sha256: string;
}

/** Makes a local project that holds the example, saves it and opens it. */
export async function createExample(deps: ExampleDeps, input: unknown): Promise<Outcome> {
  if (deps.example === undefined) {
    return { ok: false, error: "This build of EPSq does not include the example." };
  }
  const person = text(record(input).person);
  if (person === "") return { ok: false, error: "Give the name approvals record." };
  const instance = await readyInstance(deps);
  if (!instance.ok) return instance;
  const saved = await deps.store.projects();
  if (!saved.ok) return saved;
  const published: PublishedList[] = JSON.parse(
    await readFile(join(deps.example, "code-lists.json"), "utf8"),
  );
  const lists = await readCodeLists(published, deps.download);
  if (!lists.ok) console.warn(`example: its code lists are left out: ${lists.error}`);
  const project = {
    ...localProject(randomUUID(), {
      name: exampleName(saved.value.map((p) => p.name)),
      srid: SRID,
      person,
    }),
    example: { codeLists: lists.ok },
  };
  return prepareAndOpen(deps, instance.value, project, {
    data: join(deps.example, "example.sql"),
    codeLists: lists.ok ? lists.value : [],
  });
}

/** The example's project name, numbered when it is made again beside an earlier one. */
export function exampleName(taken: readonly string[]): string {
  const name = "Berlin Mitte example";
  if (!taken.includes(name)) return name;
  let n = 2;
  while (taken.includes(`${name} ${n}`)) n++;
  return `${name} ${n}`;
}

/**
 * Reads the published lists, all or none: the example's profile names them together. A file
 * other than the one the case was written against is refused.
 */
export async function readCodeLists(
  published: readonly PublishedList[],
  download: ExampleDeps["download"],
): Promise<Result<CodelistInput[], string>> {
  const lists: CodelistInput[] = [];
  for (const { url, type, sha256 } of published) {
    let bytes: Uint8Array;
    try {
      bytes = await download(url);
    } catch (error) {
      return err(`${url}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (createHash("sha256").update(bytes).digest("hex") !== sha256) {
      return err(`${url} is not the file the example was written against`);
    }
    const parsed = parseDictionary(new TextDecoder().decode(bytes));
    if (!parsed.ok) return err(`${url}: ${parsed.problem}`);
    lists.push({ url, type, entries: parsed.entries });
  }
  return ok(lists);
}

/**
 * What the server of the example gets besides its database: the case, for its guide and steps,
 * and its profile where the code lists it names are registered. Nothing for other projects.
 */
export function exampleEnv(
  project: SavedProject,
  folder: string | undefined,
): Record<string, string> {
  if (project.kind !== "local" || project.example === undefined || folder === undefined) return {};
  return {
    EPSQ_CASE: folder,
    ...(project.example.codeLists ? { EPSQ_PROFILE: join(folder, "profile.json") } : {}),
  };
}
