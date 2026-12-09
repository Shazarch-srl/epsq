/**
 * The module size rule of AGENTS.md ("Small, focused units"), checked by `pnpm check`: a source
 * file stays under LIMIT lines, and one already past it, listed in module-size.json with the
 * size it had, does not grow. Lower a listed size when a split shrinks its file.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const LIMIT = 600;
const budget: Record<string, number> = JSON.parse(
  readFileSync(new URL("module-size.json", import.meta.url), "utf8"),
);

const sources = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  encoding: "utf8",
})
  .split("\n")
  // Tracked or new sources, tests and throwaway spikes aside; a file deleted but not staged is gone.
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$|\.d\.ts$|^spikes\//.test(path))
  .filter((path) => existsSync(path));

const problems: string[] = [];
const shrunk: string[] = [];
for (const path of sources) {
  const lines = readFileSync(path, "utf8").split("\n").length;
  const allowed = budget[path] ?? LIMIT;
  if (lines > allowed) {
    problems.push(
      budget[path] === undefined
        ? `${path}: ${lines} lines, past ${LIMIT}. Split it along a concern.`
        : `${path}: ${lines} lines, grown from ${allowed}. A new concern gets its own module.`,
    );
  } else if (budget[path] !== undefined && lines < allowed) {
    shrunk.push(`${path}: ${lines} lines; lower its size in scripts/module-size.json.`);
  }
}
for (const line of shrunk) console.log(line);
if (problems.length > 0) {
  console.error(`Module size (AGENTS.md, "Small, focused units"):\n${problems.join("\n")}`);
  process.exit(1);
}
