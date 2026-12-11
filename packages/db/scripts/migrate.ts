/**
 * Applies the pending EPSq migrations to the database the PG* environment variables name, as
 * a role that owns or may create schemas. Both compose stacks run it in their `migrate`
 * service. `node packages/db/scripts/migrate.ts`
 */
import pg from "pg";
import { applyMigrations, readMigrations } from "../src/migrations.ts";

// Notices of objects that already exist are not news to whoever runs this.
const client = new pg.Client({ options: "-c client_min_messages=warning" });
await client.connect();
try {
  for (const name of await applyMigrations(client, await readMigrations())) {
    console.log(`applied ${name}`);
  }
  console.log("migrations up to date");
} finally {
  await client.end();
}
