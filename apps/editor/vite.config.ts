import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { normalizeRoot } from "./normalize-root";

/**
 * The editor's directory with one spelling (real path, upper-case drive letter). Vite's HTML proxy modules are keyed by path
 * strings, so a build started from `c:\...` while Rollup resolves `C:\...` fails; the root and both inputs derive from this.
 */
const root = normalizeRoot(dirname(fileURLToPath(import.meta.url)));

/**
 * Two pages: the editor (`index.html`) and the play frame (`play.html`), which the editor loads into
 * `<iframe sandbox="allow-scripts">`. A sandboxed frame has an opaque origin, so its module scripts are
 * fetched with CORS: serve `assets/*` with `Access-Control-Allow-Origin: *` (`public/_headers` does it for
 * Netlify and Cloudflare Pages; the dev and preview servers already do).
 */
export default defineConfig({
  root,
  plugins: [react()],
  build: {
    outDir: "dist/app",
    target: "es2022",
    rollupOptions: {
      input: {
        index: join(root, "index.html"),
        play: join(root, "play.html"),
      },
    },
  },
  worker: { format: "es" },
  server: { cors: true },
  preview: { cors: true },
});
