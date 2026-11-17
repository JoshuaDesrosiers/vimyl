/**
 * Builds the editor with Vite and serves it to a Playwright page from `http://griddle.test/`, the way the other e2e specs
 * serve their harnesses: from memory, no dev server and no port. Every response carries `access-control-allow-origin: *`,
 * which is what the sandboxed play frame (opaque origin) needs to load its module scripts, so the specs also prove the
 * deployment rule in `apps/editor/public/_headers`.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import type { Page } from "@playwright/test";

export const ORIGIN = "http://griddle.test";

interface Served {
  body: Buffer;
  type: string;
}

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  wasm: "application/wasm",
  woff2: "font/woff2",
  woff: "font/woff",
  json: "application/json",
};

let built: Promise<Map<string, Served>> | null = null;

/**
 * Builds the editor once per test process: `vite build` runs in a child process (Playwright's own module loader does not
 * mix with Vite's) into a temporary folder that is removed when the process ends, and the files are read into memory.
 */
export function buildEditor(): Promise<Map<string, Served>> {
  built ??= (async () => {
    const editorDir = join(__dirname, "..", "..", "apps", "editor");
    const viteBin = join(createRequire(join(editorDir, "package.json")).resolve("vite/package.json"), "..", "bin", "vite.js");
    const out = mkdtempSync(join(tmpdir(), "griddle-editor-"));
    process.on("exit", () => rmSync(out, { recursive: true, force: true }));
    execFileSync(process.execPath, [viteBin, "build", "--logLevel", "error", "--outDir", out, "--emptyOutDir"], { cwd: editorDir, stdio: "pipe", env: { ...process.env, NODE_ENV: "production" } });
    const files = new Map<string, Served>();
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else {
          const rel = `/${relative(out, full).replace(/\\/g, "/")}`;
          files.set(rel, { body: readFileSync(full), type: TYPES[rel.slice(rel.lastIndexOf(".") + 1)] ?? "application/octet-stream" });
        }
      }
    };
    walk(out);
    if (!files.has("/index.html") || !files.has("/play.html")) throw new Error("the editor build has no index.html or play.html");
    return files;
  })();
  return built;
}

/** Makes `page` serve the editor. Returns the number of requests served, by path. */
export async function serveEditor(page: Page): Promise<Map<string, number>> {
  const files = await buildEditor();
  const hits = new Map<string, number>();
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    hits.set(path, (hits.get(path) ?? 0) + 1);
    const f = files.get(path);
    if (f === undefined) return route.fulfill({ status: 404, body: "not found", headers: { "access-control-allow-origin": "*" } });
    return route.fulfill({ status: 200, body: f.body, headers: { "content-type": f.type, "access-control-allow-origin": "*", "cache-control": "no-store" } });
  });
  return hits;
}

/** Opens the editor and waits until the stage has drawn its first frame. */
export async function openEditor(page: Page): Promise<void> {
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(
    () => {
      const e = (window as unknown as { __griddle?: { stats: { value: { backend: string } } } }).__griddle;
      return e !== undefined && e.stats.value.backend !== "none";
    },
    undefined,
    { timeout: 60_000 },
  );
}

/** The editor object the page exposes for tests (`window.__griddle`). */
export interface EditorHandle {
  doc: { value: { text(): string; dirty: { value: boolean }; file: { value: unknown } } };
  layout: { mode: { value: string } };
  project: {
    value: {
      selection: { items: { value: unknown[] } };
      activeOwner: { value: string | null };
      registry: { value: Map<string, { fields: { key: string; type: string }[] }> };
      scripts: { value: Map<string, { text: string }> };
    };
  };
  play: { state: { value: string }; diagnostics: { value: { code: string; message: string; severity: string }[] } };
  stage: {
    value: {
      host: { player: { scale: number; kind: string } | null; rectOf(id: string): { x: number; y: number; w: number; h: number } | null };
      model: { view: { value: { zoom: number; panX: number; panY: number; dpr: number } } };
    } | null;
  };
  stats: { value: { ms: number; entities: number; backend: string; scale: number; state: string } };
}
