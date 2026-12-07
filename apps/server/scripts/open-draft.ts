/**
 * Opens a case's colleague draft (its `draft.json`) in the connected database (PG* environment
 * variables), as the editor would: `node apps/server/scripts/open-draft.ts <draft.json>`.
 * A change set with the same intent already in the ledger is left as it is.
 */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { loadRegistry } from "@epsq/db";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { openDraft, parseDraft } from "../src/case.ts";
import { createEditing } from "../src/editing.ts";
import { poolTransact } from "../src/transaction.ts";

const [file] = process.argv.slice(2);
if (file === undefined) {
  console.error("usage: open-draft <draft.json>");
  process.exit(2);
}
const draft = parseDraft(JSON.parse(await readFile(file, "utf8")));
if (!draft.ok) {
  console.error(`${file}: ${draft.error}`);
  process.exit(1);
}
const pool = new pg.Pool();
try {
  const editing = createEditing({
    registry: await loadRegistry(pool),
    profile: NO_PROFILE,
    transact: poolTransact(pool),
    newId: randomUUID,
    now: () => new Date(),
  });
  const opened = await openDraft(editing, draft.value);
  if (!opened.ok) {
    console.error(`${file}: ${opened.error}`);
    process.exitCode = 1;
  } else {
    console.log(
      opened.value.opened
        ? `Opened "${draft.value.intent}" as ${draft.value.person}`
        : `"${draft.value.intent}" is already in the ledger`,
    );
  }
} finally {
  await pool.end();
}
