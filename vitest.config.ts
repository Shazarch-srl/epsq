import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.{ts,tsx}"],
    // Vitest empties CSS imports by default; the token contrast test reads tokens.css.
    css: { include: [/tokens\.css/] },
  },
});
