/**
 * Gathers the Berlin Mitte example (ADR-0033) into a folder an EPSq server reads as its case:
 * the rows `cases/berlin-mitte/build-example.sh` built, the case's files and its guide. The
 * AdV code lists must not be in it: their terms are not established (THIRD_PARTY_NOTICES.md).
 */
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { err, ok, type Result } from "@epsq/core";
import { desktopText, guidePage } from "./guide-page.ts";

const root = new URL("../../../", import.meta.url);
const fromRoot = (path: string) => fileURLToPath(new URL(path, root));
const CASE = "cases/berlin-mitte/";
const DATA = `${CASE}.cache/example.sql`;
const SURVEY = `${CASE}survey-2026/`;

/** Where the guide's documents' links lead once they are pages beside each other. */
const LINKS = {
  [`../../${SURVEY}README.md`]: "survey.html",
  [`../../${SURVEY}gable-end.jpg`]: "gable-end.jpg",
  [`../../${SURVEY}annex.geojson`]: "annex.geojson",
  "gable-end.jpg": "gable-end.jpg",
  "annex.geojson": "annex.geojson",
};

/** Writes the example into `folder`; refuses, with the command to run, when its rows have not been built. */
export async function stageExample(folder: string): Promise<Result<undefined, string>> {
  try {
    await access(fromRoot(DATA));
  } catch {
    return err(`${DATA} is missing. Build it with: sh ${CASE}build-example.sh`);
  }
  await mkdir(`${folder}guide`, { recursive: true });
  await copyFile(fromRoot(DATA), `${folder}example.sql`);
  for (const name of ["check.sql", "profile.json", "code-lists.json"]) {
    await copyFile(fromRoot(CASE + name), folder + name);
  }
  const info = JSON.parse(await readFile(fromRoot(`${CASE}case.json`), "utf8")) as object;
  await writeFile(
    `${folder}case.json`,
    `${JSON.stringify({ ...info, guide: "index.html" }, null, 2)}\n`,
  );
  for (const name of ["gable-end.jpg", "annex.geojson"]) {
    await copyFile(fromRoot(SURVEY + name), `${folder}guide/${name}`);
  }
  const page = async (from: string, to: string) =>
    writeFile(
      `${folder}guide/${to}`,
      guidePage(desktopText(await readFile(fromRoot(from), "utf8")), LINKS),
    );
  await page("docs/tutorial/berlin-mitte.md", "index.html");
  await page(`${SURVEY}README.md`, "survey.html");
  return ok(undefined);
}
