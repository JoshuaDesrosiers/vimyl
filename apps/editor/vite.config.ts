import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Two pages: the editor (`index.html`) and the play frame (`play.html`), which the editor loads into
 * `<iframe sandbox="allow-scripts">`. A sandboxed frame has an opaque origin, so its module scripts are
 * fetched with CORS: serve `assets/*` with `Access-Control-Allow-Origin: *` (`public/_headers` does it for
 * Netlify and Cloudflare Pages; the dev and preview servers already do).
 */
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist/app",
    target: "es2022",
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL("./index.html", import.meta.url)),
        play: fileURLToPath(new URL("./play.html", import.meta.url)),
      },
    },
  },
  worker: { format: "es" },
  server: { cors: true },
  preview: { cors: true },
});
