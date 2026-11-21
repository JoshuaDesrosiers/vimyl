import { defineConfig } from "vite";
import { resolve } from "node:path";

// Two pages: the editor and the docs. The docs page reads Markdown from the repo's docs/ folder.
export default defineConfig({
  server: { fs: { allow: [resolve(__dirname, "../..")] } },
  build: {
    rollupOptions: {
      input: { main: resolve(__dirname, "index.html"), docs: resolve(__dirname, "docs.html") },
    },
  },
});
