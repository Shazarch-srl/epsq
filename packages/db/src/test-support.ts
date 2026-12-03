/** Test helpers only; nothing in the package imports this file. */
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

/** A PGlite database with every migration applied in name order, as migrate.sh does. */
export async function migrated(): Promise<PGlite> {
  const db = new PGlite();
  const dir = new URL("../migrations/", import.meta.url);
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(name, dir), "utf8"));
  }
  return db;
}
