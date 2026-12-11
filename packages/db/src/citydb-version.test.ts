/**
 * One 3DCityDB version across the repository: the setup scripts EPSq ships for local projects,
 * the database image of the Docker stacks, and the metadata the registry's tests read. An
 * update changes all three together, and the citydb-tool image with them when it must
 * (packages/db/citydb/README.md).
 */
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { CITYDB_SCRIPTS } from "./project.ts";

const root = new URL("../../../", import.meta.url);
const text = (path: string) => readFile(new URL(path, root), "utf8");

/** The 3DCityDB version in a compose file's `3dcitydb/3dcitydb-pg:<pg>-<postgis>-<3dcitydb>`. */
const imageVersion = async (file: string) =>
  /3dcitydb\/3dcitydb-pg:\d+-[\d.]+-([\d.]+)/.exec(await text(file))?.[1];

/** The tag of the `3dcitydb/citydb-tool` image a file runs. */
const toolTag = async (file: string) =>
  /3dcitydb\/citydb-tool:([\w.-]+)/.exec(await text(file))?.[1];

describe("the 3DCityDB version", () => {
  it("is the same in the shipped scripts, both Docker stacks and the registry fixture", async () => {
    const shipped = (await text("packages/db/citydb/version.txt")).trim();
    const fixture = JSON.parse(await text("packages/schema/fixtures/citydb-metadata.json"));
    expect({
      compose: await imageVersion("compose.yaml"),
      composeDev: await imageVersion("compose-dev.yaml"),
      fixture: fixture.citydbVersion,
    }).toEqual({ compose: shipped, composeDev: shipped, fixture: shipped });
  });

  it("ships the setup script local projects run", async () => {
    expect(await readFile(`${CITYDB_SCRIPTS}create-db.sql`, "utf8")).toContain(
      "\\ir schema/schema.sql",
    );
  });
});

describe("the citydb-tool image", () => {
  it("is the same in every script that runs it and in the import instructions", async () => {
    const files = [
      "packages/db/scripts/exchange.sh",
      "cases/berlin-mitte/load.sh",
      "cases/compat.sh",
      "docs/architecture/deployment.md",
    ];
    const tags = await Promise.all(files.map(toolTag));
    expect(tags[0]).toBeDefined();
    expect(tags).toEqual(files.map(() => tags[0]));
  });
});
