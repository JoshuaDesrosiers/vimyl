import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Shared settings of every vitest project (see `vitest.workspace.ts`, which defines the `unit`
 * and `perf` projects and says which test files belong to which). Projects extend this file,
 * so test/benchmark `include` lists live in the workspace, not here (arrays are concatenated
 * when configs are merged).
 */
export default defineConfig({
  resolve: {
    alias: [
      // User scripts import the engine as `@griddle/engine`; it is `@griddle/core`.
      { find: /^@griddle\/engine$/, replacement: fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)) },
      // The example scripts import the built-in physics components from `@griddle/physics`, and the effects from `@griddle/fx`.
      // The aliases match the bare name only: subpaths (`@griddle/physics/rigid-body`, which the player imports one by one)
      // resolve through the package's `exports`.
      { find: /^@griddle\/physics$/, replacement: fileURLToPath(new URL("./packages/physics/src/index.ts", import.meta.url)) },
      { find: /^@griddle\/fx$/, replacement: fileURLToPath(new URL("./packages/fx/src/index.ts", import.meta.url)) },
    ],
  },
});
