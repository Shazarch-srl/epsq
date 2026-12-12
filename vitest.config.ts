import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.{ts,tsx}"],
    // Vitest empties CSS imports by default; the token contrast test reads tokens.css.
    css: { include: [/tokens\.css/] },
    // The *.db.test.ts files write the same people and change sets to one database, each in a
    // transaction it rolls back: side by side they wait for each other until they time out.
    fileParallelism: process.env.PGHOST === undefined,
  },
});
