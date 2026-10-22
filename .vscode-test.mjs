import { defineConfig } from "@vscode/test-cli";

export default defineConfig({
  tests: [{ files: "out/test/**/*.test.js" }],
  // `includeAll` is left off: on Windows it lists every file twice (drive
  // letter casing), so scripts/test/summarize-coverage.mjs adds the source
  // files no test loads instead, and drops node_modules sources.
  coverage: {
    exclude: ["**/test/**"],
  },
});
