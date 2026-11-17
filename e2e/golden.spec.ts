/**
 * Render backends in real browsers (spec `render-backends`, tasks 8 and 9, requirements R1.3,
 * R3.3, R5.1, R5.2, R6.1).
 *
 * Every golden scene in `packages/render/test/golden/` renders on the WebGL2 backend and on the
 * Canvas2D backend. Both native-resolution buffers must be byte-identical to each other and to the
 * hash in `expected.json` (which the Node run in `golden.test.ts` produces with its CPU
 * rasterizer). The presented canvas must be an exact integer upscale of the native buffer, at
 * integer and at fractional device pixel ratios.
 *
 * Run: `pnpm e2e` (all browsers), or `pnpm e2e --project=chromium`. `msedge` uses an installed
 * Microsoft Edge instead of a downloaded Chromium.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import type { RunOptions, RunResult } from "./harness/entry";

const golden = join(__dirname, "..", "packages", "render", "test", "golden");
const scenes = readdirSync(golden)
  .filter((f) => f.endsWith(".grd"))
  .map((f) => f.slice(0, -4))
  .sort();
const expected = JSON.parse(readFileSync(join(golden, "expected.json"), "utf8")) as Record<string, string>;
const source = (name: string): string => readFileSync(join(golden, `${name}.grd`), "utf8");

let bundle = "";
test.beforeAll(async () => {
  const result = await build({
    entryPoints: [join(__dirname, "harness", "entry.ts")],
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

async function render(page: Page, name: string, kind: "webgl2" | "canvas2d", options: RunOptions = {}): Promise<RunResult> {
  const src = source(name);
  return page.evaluate(([s, k, o]) => window.griddleRender.run(s, k, o), [src, kind, options] as const);
}

/** The index of the first differing pixel, as text, or `null`. */
function firstDiff(a: number[], b: number[], width: number): string | null {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) return `pixel ${i} (x ${i % width}, y ${Math.floor(i / width)}): ${(a[i] ?? 0).toString(16)} vs ${(b[i] ?? 0).toString(16)}`;
  }
  return null;
}

test.describe("golden scenes: WebGL2 and Canvas2D are byte-identical (R1.3)", () => {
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

  test("each post pass on its own matches too", async ({ page }) => {
    await open(page);
    const src = source("post");
    for (const pass of ["Scanlines { strength: 0.3 }", "DitherVignette { radius: 0.6  softness: 0.9 }", "PaletteLock { palette: dusk }", "Outline { color: p }"]) {
      const text = src.replace(/camera main \{[\s\S]*?\n  \}/, `camera main {\n    ${pass}\n  }`);
      const [gl, cpu] = await page.evaluate(
        async ([s]) => [await window.griddleRender.run(s, "webgl2"), await window.griddleRender.run(s, "canvas2d")] as const,
        [text] as const,
      );
      expect(firstDiff(gl.native, cpu.native, gl.w), pass).toBeNull();
    }
  });
});

test.describe("palette swaps and painting stay identical (R2.2, R2.3)", () => {
  test("a LUT-only recolor", async ({ page }) => {
    await open(page);
    const preset = { sweetie: { k: "#000000", w: "#ffd1dc", y: "#00ffff" } };
    const gl = await render(page, "sprites", "webgl2", { preset });
    const cpu = await render(page, "sprites", "canvas2d", { preset });
    const plain = await render(page, "sprites", "canvas2d");
    expect(firstDiff(gl.native, cpu.native, gl.w)).toBeNull();
    expect(cpu.hash).not.toBe(plain.hash);
  });

  test("one painted texel", async ({ page }) => {
    await open(page);
    const paint = ["gem", 0, 2, 2, 7] as [string, number, number, number, number];
    const gl = await render(page, "sprites", "webgl2", { paint });
    const cpu = await render(page, "sprites", "canvas2d", { paint });
    const plain = await render(page, "sprites", "canvas2d");
    expect(firstDiff(gl.native, cpu.native, gl.w)).toBeNull();
    // Every visible copy of the gem sprite shows the painted pixel, and nothing else changed.
    const changed = cpu.native.filter((p, i) => p !== plain.native[i]).length;
    expect(changed).toBeGreaterThanOrEqual(3);
    expect(changed).toBeLessThanOrEqual(5);
  });
});

test.describe("integer upscale at any device pixel ratio (R3.3, R5.2)", () => {
  for (const dpr of [1, 1.25, 1.5, 1.75, 2, 2.625]) {
    test(`dpr ${dpr}: every artboard pixel is an exact scale x scale block, centered, on both backends`, async ({ page }) => {
      await open(page);
      const options = { cssW: 401, cssH: 263, dpr };
      const [gl, cpu] = [await render(page, "sprites", "webgl2", options), await render(page, "sprites", "canvas2d", options)];
      for (const r of [gl, cpu]) {
        expect(r.backingW).toBe(Math.round(401 * dpr));
        expect(r.backingH).toBe(Math.round(263 * dpr));
        expect(r.scale).toBe(Math.max(1, Math.floor(Math.min(r.backingW / r.w, r.backingH / r.h))));
        expect(parseFloat(r.styleWidth) * dpr).toBeCloseTo(r.backingW, 2); // CSS serializes about 6 significant digits
        const bad: string[] = [];
        for (let y = 0; y < r.h * r.scale; y++) {
          for (let x = 0; x < r.w * r.scale; x++) {
            const want = r.native[Math.floor(y / r.scale) * r.w + Math.floor(x / r.scale)]!;
            const got = r.presented[(y + r.offsetY) * r.backingW + (x + r.offsetX)]!;
            // The page compositor reads back opaque pixels: ignore alpha of transparent ones.
            if ((got & 0xffffff) !== (want & 0xffffff) && bad.length < 3) bad.push(`(${x},${y}): ${got.toString(16)} want ${want.toString(16)}`);
          }
        }
        expect(bad, `${r.kind} at dpr ${dpr}`).toEqual([]);
      }
      expect(firstDiff(gl.presented, cpu.presented, gl.backingW)).toBeNull();
    });
  }
});

test.describe("context loss (R5.1)", () => {
  test("after loss and restore the WebGL2 backend renders the same pixels with no help from the page", async ({ page }) => {
    await open(page);
    for (const name of scenes) {
      const before = await render(page, name, "webgl2");
      const after = await render(page, name, "webgl2", { loseContext: true });
      expect(after.contextLostEvents).toBe(1);
      expect(after.hash).toBe(before.hash);
      expect(firstDiff(after.presented, before.presented, after.backingW)).toBeNull();
    }
  });
});

test.describe("performance (R6.1)", () => {
  test("96x64, 50 nodes, 4 post passes: CPU time per frame, paced like a real player", async ({ page, browserName }) => {
    await open(page);
    const results = [await page.evaluate(() => window.griddleRender.bench("webgl2", 120)), await page.evaluate(() => window.griddleRender.bench("canvas2d", 120))];
    for (const r of results) {
      console.log(`${r.kind}: ${r.msPerFrame.toFixed(4)} ms/frame, ${r.nodes} nodes, ${r.passes} passes (budget 0.3 desktop, 1.5 phone)`);
      expect(r.nodes).toBe(50);
      expect(r.passes).toBe(4);
    }
    // Playwright's WebKit build is a software port (and rounds timers to 1 ms): its numbers are logged, not asserted.
    if (browserName === "webkit") return;
    // Headless CI browsers rasterize WebGL in software and clamp timers to 0.1 ms, so they are not
    // the budget's reference hardware. The WebGL2 path must still fit the phone budget (it is the
    // path phones use); the Canvas2D fallback gets 2x headroom. The 0.3 ms desktop line is held by
    // `render-budget.test.ts` and `pnpm bench`.
    expect(results[0]!.msPerFrame).toBeLessThanOrEqual(1.5);
    expect(results[1]!.msPerFrame).toBeLessThanOrEqual(3);
  });
});