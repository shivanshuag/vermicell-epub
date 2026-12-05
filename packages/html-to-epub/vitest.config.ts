import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { conditions: ["vermicell-source"] },
  ssr: { resolve: { conditions: ["vermicell-source"] } },
  test: {
    name: "html-to-epub",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    testTimeout: 120_000,
    // Temporary folders go in one per test file, deleted after it (../../vitest.tmp.ts).
    setupFiles: ["../../vitest.tmp.ts"],
  },
});
