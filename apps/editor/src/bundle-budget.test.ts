/**
 * Cold-load budget of the editor (spec `editor-shell`, R9.2; `quality-bar.md`: "Editor cold load <= 2 s on a 4G mid-range
 * laptop"). It builds the editor with Vite and measures what a first visit has to download: the entry script, the chunks it
 * imports statically, the style sheet and the fonts the style sheet names. Lazy chunks (the runtime's components, esbuild-wasm
 * and its worker) are not on the path of the first frame.
 *
 * The network is modelled, not slept: "Fast 4G" is 1.6 Mbit/s with a 150 ms round trip (Chrome DevTools' preset). The page costs
 * one round trip for the HTML, one for the entry script and its siblings (the browser fetches them in parallel), one for
 * the lazy chunks the first mount needs, and the bytes of all of them at the line rate. The remaining half second of the
 * 2 s budget is for parsing and running the code, which `e2e/editor/perf.spec.ts` measures in a browser with a throttled CPU.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeRoot } from "../normalize-root";

/** The budgets. Measured on the build below and kept about 10% above it; raising one needs a reason in the pull request. */
const BUDGET = {
  /** Gzipped bytes the first paint needs: HTML, entry chunks, CSS, fonts. */
  firstLoadGz: 200_000,
  /** The largest single script chunk, gzipped. A bigger one means something heavy joined the entry. */
  largestChunkGz: 125_000,
  /** The modelled time on Fast 4G until the last first-load byte arrives. */
  networkMs: 1_400,
};

const NETWORK = { bytesPerMs: 1_600_000 / 8 / 1000, rttMs: 150 };

const here = dirname(fileURLToPath(import.meta.url));
const editorDir = normalizeRoot(join(here, ".."));
let out = "";

/** Builds the editor into `outDir` with the process started in `cwd`. Returns null on success, the error text when the build fails. */
function viteBuild(cwd: string, outDir: string): string | null {
  const viteBin = join(createRequire(join(editorDir, "package.json")).resolve("vite/package.json"), "..", "bin", "vite.js");
  try {
    execFileSync(process.execPath, [viteBin, "build", "--logLevel", "error", "--outDir", outDir, "--emptyOutDir"], { cwd, stdio: "pipe", env: { ...process.env, NODE_ENV: "production" } });
    return null;
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? e);
  }
}

const gz = (path: string): number => gzipSync(readFileSync(path), { level: 9 }).length;

/** Every `./x.js` a built chunk imports statically (minified `from"./x.js"` and `import"./x.js"`). */
function staticImports(code: string): string[] {
  const found: string[] = [];
  for (const m of code.matchAll(/(?:\bfrom|\bimport)\s*["']\.\/([^"']+\.js)["']/g)) found.push(m[1]!);
  return found;
}

/** The files of the first load, from `index.html`: entry scripts, preloads, style sheets, then the fonts the sheets name. */
function firstLoad(root: string): { html: number; scripts: Map<string, number>; css: Map<string, number>; fonts: Map<string, number> } {
  const html = readFileSync(join(root, "index.html"), "utf8");
  const refs = [...html.matchAll(/(?:src|href)="\/?([^"]+\.(?:js|css))"/g)].map((m) => m[1]!);
  const scripts = new Map<string, number>();
  const css = new Map<string, number>();
  const visit = (file: string): void => {
    if (scripts.has(file)) return;
    const path = join(root, file);
    scripts.set(file, gz(path));
    const dir = dirname(file);
    for (const dep of staticImports(readFileSync(path, "utf8"))) visit(dir === "." ? dep : `${dir}/${dep}`);
  };
  for (const ref of refs) {
    if (ref.endsWith(".css")) css.set(ref, gz(join(root, ref)));
    else visit(ref);
  }
  const fonts = new Map<string, number>();
  for (const sheet of css.keys()) {
    // A face with a `unicode-range` that does not include the ASCII of the first paint (`U+0020`) is fetched only when a text uses a
    // character of its range (the full Latin faces behind the subsets of `theme/fonts.css`), so it is not part of the first load.
    const text = readFileSync(join(root, sheet), "utf8")
      .split("@font-face")
      .filter((face) => !/unicode-range:/.test(face) || /unicode-range:[^;}]*U\+0020/.test(face))
      .join("@font-face");
    for (const m of text.matchAll(/url\(([^)]+\.woff2)\)/g)) {
      const rel = m[1]!.replace(/["']/g, "").replace(/^\.\.?\//, "").replace(/^\//, "");
      const path = join(root, dirname(sheet) === "." ? "" : dirname(sheet).replace(/[^/\\]+/g, "..").replace(/\.\.$/, ""), rel);
      const candidates = [path, join(root, rel), join(root, "assets", rel.split("/").pop()!)];
      const hit = candidates.find((p) => {
        try {
          return statSync(p).isFile();
        } catch {
          return false;
        }
      });
      if (hit !== undefined) fonts.set(rel, statSync(hit).size);
    }
  }
  return { html: gzipSync(Buffer.from(html)).length, scripts, css, fonts };
}

describe("editor cold-load budget", () => {
  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), "griddle-bundle-"));
    const failure = viteBuild(editorDir, out);
    if (failure !== null) throw new Error(failure);
  }, 120_000);

  afterAll(() => {
    if (out !== "") rmSync(out, { recursive: true, force: true });
  });

  it("downloads no more than the budget on a first visit, and the modelled Fast 4G time is within 1.5 s", () => {
    const load = firstLoad(out);
    const sum = (m: Map<string, number>): number => [...m.values()].reduce((a, b) => a + b, 0);
    // Fonts are already compressed; they count at their file size.
    const total = load.html + sum(load.scripts) + sum(load.css) + sum(load.fonts);
    // HTML, then scripts and the sheet in parallel, then the lazy chunks of the first mount and the fonts the sheet names.
    const rounds = 3;
    const ms = rounds * NETWORK.rttMs + total / NETWORK.bytesPerMs;
    console.log(
      `editor first load: ${(total / 1000).toFixed(1)} kB gz (html ${load.html}, scripts ${sum(load.scripts)} in ${load.scripts.size} files, css ${sum(load.css)}, fonts ${sum(load.fonts)}); ` +
        `Fast 4G model ${ms.toFixed(0)} ms (budget ${BUDGET.networkMs} ms, ${BUDGET.firstLoadGz} bytes)`,
    );
    expect(load.scripts.size).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(BUDGET.firstLoadGz);
    expect(ms).toBeLessThanOrEqual(BUDGET.networkMs);
  });

  it("keeps the heavy dependencies out of the entry: esbuild-wasm, its wasm and the Rapier wasm load only on demand", () => {
    const load = firstLoad(out);
    const biggest = Math.max(...load.scripts.values());
    expect(biggest).toBeLessThanOrEqual(BUDGET.largestChunkGz);
    const assets = readdirSync(join(out, "assets"));
    const wasm = assets.filter((f) => f.endsWith(".wasm"));
    // The wasm files are built (the build worker and the physics chunk need them) but no first-load file names them.
    for (const w of wasm) for (const file of load.scripts.keys()) expect(readFileSync(join(out, file), "utf8")).not.toContain(w);
  });

  it("loads CodeMirror, the TypeScript service and the script workers only when Code mode first opens (editor-scripts R4.2)", () => {
    const load = firstLoad(out);
    const assets = readdirSync(join(out, "assets"));
    // They are built, each as a chunk of its own ...
    for (const part of [/^CodeEditorHost-.*\.js$/, /^ts\.worker-.*\.js$/, /^schema\.worker-.*\.js$/, /^build\.worker-.*\.js$/]) expect(assets.some((f) => part.test(f)), String(part)).toBe(true);
    // ... and nothing on the first-load path carries them: not the editor, not the language service, not the workers.
    for (const file of load.scripts.keys()) {
      const code = readFileSync(join(out, file), "utf8");
      for (const marker of ["cm-content", "cm-editor", "createLanguageService", "ts.worker", "schema.worker", "lib.es2022.d.ts"]) expect(code, `${file} has ${marker}`).not.toContain(marker);
    }
  });

  it("serves the play frame its own page, so the editor's entry never carries the sandboxed frame's code", () => {
    const play = readFileSync(join(out, "play.html"), "utf8");
    const index = readFileSync(join(out, "index.html"), "utf8");
    expect(play).not.toBe(index);
    expect(play).toMatch(/<script type="module"[^>]*src="[^"]+\.js"/);
  });
});

describe("the build does not depend on how the working directory is spelled", () => {
  // Vite on Windows keys its HTML proxy modules by path string: `c:\...` and `C:\...` used to be two different modules.
  it.skipIf(process.platform !== "win32")("builds when the process starts in a directory with a lower-case drive letter", () => {
    const lower = editorDir.replace(/^[A-Z]:/, (d) => d.toLowerCase());
    expect(lower).not.toBe(editorDir);
    const dir = mkdtempSync(join(tmpdir(), "griddle-case-"));
    try {
      expect(viteBuild(lower, dir)).toBeNull();
      expect(statSync(join(dir, "index.html")).isFile()).toBe(true);
      expect(statSync(join(dir, "play.html")).isFile()).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);

  it("builds when the process starts in the normalized directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "griddle-case-"));
    try {
      expect(viteBuild(editorDir, dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
