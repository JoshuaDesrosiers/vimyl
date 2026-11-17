/**
 * Effects and post-processing in real browsers (spec `fx-post-camera`, tasks 7 and 8, requirements R4.3, R5.2).
 *
 * Every golden scene of `packages/fx/src/test-scenes.ts` renders on the WebGL2 backend and on the Canvas2D backend with the post
 * passes the fx components hand over (tints, particles, damage trail, shake, follow, scanlines, dither vignette, palette lock,
 * outline). Both native-resolution buffers must be byte-identical to each other and to the hash in
 * `packages/fx/test/golden/expected.json` (which the Node run in `golden.test.ts` produces with its CPU rasterizer).
 * The reduced-motion tests drive the browser's own `prefers-reduced-motion` through Playwright's media emulation.
 *
 * Run: `pnpm e2e` (all browsers), or `pnpm e2e --project=chromium`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import type { FxRun } from "./harness/fx-entry";

const expected = JSON.parse(readFileSync(join(__dirname, "..", "packages", "fx", "test", "golden", "expected.json"), "utf8")) as Record<string, string>;
const scenes = Object.keys(expected).sort();

let bundle = "";
test.beforeAll(async () => {
  const result = await build({
    entryPoints: [join(__dirname, "harness", "fx-entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    write: false,
    logLevel: "silent",
  });
  bundle = result.outputFiles[0]!.text;
});

async function open(page: Page): Promise<void> {
  await page.setContent("<!doctype html><html><body></body></html>");
  await page.addScriptTag({ content: bundle });
}

const render = (page: Page, name: string, kind: "webgl2" | "canvas2d"): Promise<FxRun> => page.evaluate(([n, k]) => window.griddleFx.run(n, k), [name, kind] as const);

function firstDiff(a: number[], b: number[], width: number): string | null {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) return `pixel ${i} (x ${i % width}, y ${Math.floor(i / width)}): ${(a[i] ?? 0).toString(16)} vs ${(b[i] ?? 0).toString(16)}`;
  }
  return null;
}

test.describe("fx golden scenes: WebGL2 and Canvas2D are byte-identical (R4.3)", () => {
  for (const name of scenes) {
    test(name, async ({ page }) => {
      await open(page);
      const gl = await render(page, name, "webgl2");
      const cpu = await render(page, name, "canvas2d");
      expect(gl.kind).toBe("webgl2");
      expect(cpu.kind).toBe("canvas2d");
      expect(gl.diagnostics).toEqual([]);
      expect(cpu.diagnostics).toEqual([]);
      expect(firstDiff(gl.native, cpu.native, gl.w)).toBeNull();
      expect(gl.hash).toBe(cpu.hash);
      expect(cpu.hash).toBe(expected[name]);
    });
  }
});

test.describe("prefers-reduced-motion (R5.2)", () => {
  test("the watcher reads the media query and follows it live; camera shake obeys", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await open(page);
    expect(await page.evaluate(() => window.griddleFx.watch())).toBe(false);
    expect((await page.evaluate(() => window.griddleFx.motion())).shakesWhenOn).toBe(true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => page.evaluate(() => window.griddleFx.state().on)).toBe(true);
    expect((await page.evaluate(() => window.griddleFx.state())).events).toEqual([true]);
    const m = await page.evaluate(() => window.griddleFx.motion());
    expect(m.on).toBe(true);
    expect(m.shakesWhenOn).toBe(false);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(() => page.evaluate(() => window.griddleFx.state().on)).toBe(false);
  });
});

