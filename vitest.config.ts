import path from "node:path"

import { defineConfig } from "vitest/config"

const root = import.meta.dirname

/**
 * Two projects:
 * - unit: pure rules and the domain functions with their database calls faked. No
 *   database, no server, no env. `npm run test:unit`.
 * - integration: the domain flows against the real database, and the HTTP routes against
 *   a running server (TEST_BASE). Needs freshly seeded data. `npm run test:integration`.
 *
 * Both import server modules directly, so `server-only` (which throws outside a React
 * Server Components build) is replaced with an empty module.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.join(root, "src"),
      "server-only": path.join(root, "tests/helpers/empty-module.ts"),
    },
  },
  test: {
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts", "src/server/**/*.ts"],
      exclude: ["src/generated/**", "**/*.d.ts"],
      reporter: ["text-summary", "text", "html", "json-summary"],
      reportsDirectory: "coverage",
    },
    projects: [
      {
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          setupFiles: ["tests/integration/setup.ts"],
          // One database, shared rows: run files one after another, tests in order.
          fileParallelism: false,
          testTimeout: 60_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
})
