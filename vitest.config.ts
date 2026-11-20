import { defineConfig } from "vitest/config";

/** One project. Tests sit next to their source as `*.test.ts`. */
export default defineConfig({
  test: {
    include: ["{packages,apps}/*/src/**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
