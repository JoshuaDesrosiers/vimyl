/**
 * The accessibility runtime in real browsers (spec `a11y-runtime`, task 8, requirements R1, R2, R3, R5, R6.1, R6.2).
 *
 * The reference HUD (`examples/hud.grd`) plus a Hit button and a Mute checkbox runs on a real canvas, on the WebGL2 backend and on
 * the forced Canvas2D backend, with the DOM mirror, focus ring, live regions and canvas semantics attached.
 *
 * - axe-core reports no violations (R6.1), also after the controls have been used.
 * - A keyboard-only journey (Tab, Space, Enter, Shift+Tab) operates the HUD, reads its values from the DOM and sees the focus ring
 *   in the pixels (R6.2, R2).
 * - The mirror lines up with the pixels at an integer scale and at a fractional DPR (R1.4).
 * - `prefers-reduced-motion` reaches the player's setting live (R3.1).
 *
 * Run: `pnpm e2e` (all browsers), or `pnpm e2e --project=chromium`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";

const hudSource = readFileSync(join(__dirname, "..", "examples", "hud.grd"), "utf8");
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

let bundle = "";
test.beforeAll(async () => {
  const result = await build({
    entryPoints: [join(__dirname, "harness", "a11y-entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    write: false,
    logLevel: "silent",
  });
  bundle = result.outputFiles[0]!.text;
});

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ghost HUD</title></head>
<body style="margin:0;background:#fff"><main><h1>Ghost HUD</h1><div id="stage"></div><p><a href="#stage">Skip</a></p></main></body></html>`;

/** The integer scale and the frame offset (device px) of a 96x64 artboard in a `w` x `h` CSS px stage at `dpr`: the render package's layout rule. */
function layoutOf(w: number, h: number, dpr: number): { scale: number; offsetX: number; offsetY: number } {
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  const scale = Math.max(1, Math.floor(Math.min(bw / 96, bh / 64)));
  return { scale, offsetX: Math.floor((bw - 96 * scale) / 2), offsetY: Math.floor((bh - 64 * scale) / 2) };
}

async function open(page: Page, backend: "webgl2" | "canvas2d"): Promise<{ kind: string; scale: number; dpr: number }> {
  await page.setContent(PAGE);
  await page.addScriptTag({ content: bundle });
  await page.addScriptTag({ content: axeSource });
  const started = await page.evaluate(([src, kind]) => window.griddleA11y.start(src, kind), [hudSource, backend] as const);
  expect(started.diagnostics).toEqual([]);
  expect(started.kind).toBe(backend);
  return started;
}

/** The accessible name of the focused element, or its role when it has none. */
const focusName = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const e = document.activeElement as HTMLElement | null;
    return e === null ? "none" : (e.getAttribute("aria-label") ?? e.textContent ?? e.tagName).trim();
  });

const facts = (page: Page) => page.evaluate(() => window.griddleA11y.facts());
const step = (page: Page, n = 1): Promise<void> => page.evaluate((frames) => window.griddleA11y.step(frames), n);

interface Violation {
  id: string;
  help: string;
  nodes: { target: unknown }[];
}
async function axeViolations(page: Page): Promise<string[]> {
  const found = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run(ctx: Document): Promise<{ violations: Violation[] }> } }).axe;
    return (await axe.run(document)).violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => JSON.stringify(n.target)).join(", ")})`);
  });
  return found;
}

for (const backend of ["webgl2", "canvas2d"] as const) {
  test.describe(`a11y on ${backend}`, () => {
    test("the mirror exposes the HUD: roles, names, values, and the canvas is an application named by the artboard", async ({ page }) => {
      await open(page, backend);
      const canvas = page.locator("canvas");
      await expect(canvas).toHaveAttribute("role", "application");
      await expect(canvas).toHaveAttribute("tabindex", "0");
      await expect(canvas).toHaveAttribute("aria-label", /^Ghost HUD/);
      await expect(canvas).toHaveAttribute("aria-describedby", /griddle-a11y-help/);
      const bar = page.getByRole("progressbar", { name: "Health" });
      await expect(bar).toHaveAttribute("aria-valuenow", "72");
      await expect(bar).toHaveAttribute("aria-valuemin", "0");
      await expect(bar).toHaveAttribute("aria-valuemax", "100");
      await expect(page.getByRole("button", { name: "Hit" })).toHaveCount(1);
      await expect(page.getByRole("checkbox", { name: "Mute" })).toHaveAttribute("aria-checked", "false");
      await expect(page.locator(".griddle-a11y p", { hasText: "SCORE 120" })).toHaveCount(1);
      await expect(page.locator("[aria-live=polite]")).toHaveCount(1);
      await expect(page.locator("[aria-live=assertive]")).toHaveCount(1);
    });

    test("axe-core: no violations, at start and after the controls were used (R6.1)", async ({ page }) => {
      await open(page, backend);
      expect(await axeViolations(page)).toEqual([]);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Space");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Space");
      await step(page, 3);
      expect(await axeViolations(page)).toEqual([]);
    });

    test("keyboard-only journey: Tab to Hit, Space and Enter lower the hp, Tab to Mute, Space toggles it, Shift+Tab goes back (R6.2, R2)", async ({ page }) => {
      await open(page, backend);
      await page.keyboard.press("Tab");
      expect(await focusName(page)).toMatch(/^Ghost HUD/); // the canvas itself, an application
      await page.keyboard.press("Tab");
      expect(await focusName(page)).toBe("Hit");
      let f = await facts(page);
      expect(f.focusSlot).toBe(await page.evaluate(() => window.griddleA11y.slotOf("hit_btn")));

      await page.keyboard.press("Space");
      await step(page);
      await expect(page.getByRole("progressbar", { name: "Health" })).toHaveAttribute("aria-valuenow", "52");
      await page.keyboard.press("Enter");
      await step(page);
      await expect(page.getByRole("progressbar", { name: "Health" })).toHaveAttribute("aria-valuenow", "32");
      f = await facts(page);
      expect(f.hits).toBe(2);

      await page.keyboard.press("Tab");
      expect(await focusName(page)).toBe("Mute");
      await page.keyboard.press("Space");
      await step(page);
      await expect(page.getByRole("checkbox", { name: "Mute" })).toHaveAttribute("aria-checked", "true");
      expect((await facts(page)).muted).toBe(true);
      await page.keyboard.press("Space");
      await step(page);
      await expect(page.getByRole("checkbox", { name: "Mute" })).toHaveAttribute("aria-checked", "false");

      await page.keyboard.press("Shift+Tab");
      expect(await focusName(page)).toBe("Hit");
    });

    test("the focus ring is in the pixels of the focused node, 2 px wide, in a palette color, and gone after blur (R2.2)", async ({ page }) => {
      await open(page, backend);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      expect(await focusName(page)).toBe("Hit");
      await step(page, 2);
      // hit_btn is at 4,4 size 18x10: the ring covers x 2..23, y 2..15 outside it.
      const color = await page.evaluate(() => window.griddleA11y.ringColor());
      expect(color).not.toBe(-1);
      const at = (x: number, y: number): Promise<number> => page.evaluate(([px, py]) => window.griddleA11y.pixel(px!, py!), [x, y]);
      for (const [x, y] of [[2, 2], [3, 2], [12, 2], [23, 2], [2, 8], [3, 8], [22, 8], [23, 8], [12, 14], [12, 15]] as const) expect(await at(x, y), `${x},${y}`).toBe(color);
      for (const [x, y] of [[1, 2], [12, 8], [24, 8]] as const) expect(await at(x, y), `${x},${y}`).not.toBe(color);
      expect((await facts(page)).ringCount).toBe(4);
      await page.keyboard.press("Tab");
      await step(page, 2);
      expect(await at(12, 14)).not.toBe(color);
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await step(page, 2);
      expect((await facts(page)).ringCount).toBe(0);
    });

    test("clicking with a pointer works the same: the mirror element takes the click (R2.3), and shows no focus ring", async ({ page }) => {
      await open(page, backend);
      const box = (await page.getByRole("button", { name: "Hit" }).boundingBox())!;
      // The element is invisible (opacity 0) but real: the mouse lands on it.
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await step(page);
      await expect(page.getByRole("progressbar", { name: "Health" })).toHaveAttribute("aria-valuenow", "52");
      expect((await facts(page)).hits).toBe(1);
      expect((await facts(page)).ringCount).toBe(0);
    });

    test("a changed text node is announced in the polite live region, once (R1.3)", async ({ page }) => {
      await open(page, backend);
      const live = page.locator("[aria-live=polite]");
      await expect(live).toHaveText("");
      await page.evaluate(() => window.griddleA11y.set("score", 130));
      await step(page);
      await expect(live).toHaveText("SCORE 130");
      await page.evaluate(() => window.griddleA11y.set("score", 140));
      await step(page, 2);
      await expect(live).toHaveText("SCORE 130");
      await step(page, 40);
      await expect(live).toHaveText("SCORE 140");
    });

    test("mirror elements sit over the pixels they describe, at the device's own pixel ratio (R1.4)", async ({ page }) => {
      const { scale, dpr } = (await open(page, backend)) as { scale: number; dpr: number };
      const want = layoutOf(480, 320, dpr);
      expect(scale).toBe(want.scale);
      const canvas = (await page.locator("canvas").boundingBox())!;
      const hit = (await page.getByRole("button", { name: "Hit" }).boundingBox())!;
      expect(hit.x - canvas.x).toBeCloseTo((want.offsetX + 4 * scale) / dpr, 0);
      expect(hit.y - canvas.y).toBeCloseTo((want.offsetY + 4 * scale) / dpr, 0);
      expect(hit.width).toBeCloseTo((18 * scale) / dpr, 0);
      expect(hit.height).toBeCloseTo((10 * scale) / dpr, 0);
      // The hp bar's track: inside its nine-slice parent at 38,32 (2 px insets): 40,34, 48 x 2.
      const bar = (await page.getByRole("progressbar", { name: "Health" }).boundingBox())!;
      const px = (v: number): number => Math.round(((v * scale) / dpr) * 10) / 10;
      expect([bar.x - canvas.x, bar.y - canvas.y, bar.width, bar.height].map((v) => Math.round(v * 10) / 10)).toEqual([
        Math.round(((want.offsetX + 40 * scale) / dpr) * 10) / 10,
        Math.round(((want.offsetY + 34 * scale) / dpr) * 10) / 10,
        px(48),
        px(2),
      ]);
      // A resize moves them with the pixels.
      const s2 = await page.evaluate(() => window.griddleA11y.resize(576, 384));
      const want2 = layoutOf(576, 384, dpr);
      expect(s2).toBe(want2.scale);
      const hit2 = (await page.getByRole("button", { name: "Hit" }).boundingBox())!;
      const canvas2 = (await page.locator("canvas").boundingBox())!;
      expect(hit2.x - canvas2.x).toBeCloseTo((want2.offsetX + 4 * s2) / dpr, 0);
      expect(hit2.width).toBeCloseTo((18 * s2) / dpr, 0);
    });
    test("prefers-reduced-motion reaches the player's setting live (R3.1)", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await open(page, backend);
      expect((await facts(page)).reducedMotion).toBe(false);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect.poll(async () => (await facts(page)).reducedMotion).toBe(true);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await expect.poll(async () => (await facts(page)).reducedMotion).toBe(false);
    });
  });
}

test.describe("a11y at a fractional device pixel ratio (R1.4)", () => {
  test.use({ deviceScaleFactor: 1.25 });

  test("elements line up with the integer-scaled pixels: 480x320 CSS at 1.25 is 600x400 device px, scale 6", async ({ page }) => {
    const started = await open(page, "canvas2d");
    expect(started.scale).toBe(6);
    const canvas = (await page.locator("canvas").boundingBox())!;
    const hit = (await page.getByRole("button", { name: "Hit" }).boundingBox())!;
    // Device pixels: the frame starts at ((600 - 576) / 2, (400 - 384) / 2) = (12, 8); hit_btn is at 4,4 and 18 x 10 artboard px.
    expect(hit.x - canvas.x).toBeCloseTo((12 + 4 * 6) / 1.25, 0);
    expect(hit.y - canvas.y).toBeCloseTo((8 + 4 * 6) / 1.25, 0);
    expect(hit.width).toBeCloseTo((18 * 6) / 1.25, 0);
    expect(hit.height).toBeCloseTo((10 * 6) / 1.25, 0);
  });
});

test.describe("a11y in a sandboxed iframe (works everywhere)", () => {
  test("without allow-same-origin, storage is unavailable and everything still works", async ({ page }) => {
    await page.setContent(`<!doctype html><html lang="en"><head><title>embed</title></head><body><main><h1>Embed</h1><iframe id="f" title="Ghost HUD" sandbox="allow-scripts" width="500" height="340"></iframe></main></body></html>`);
    const frame = page.frameLocator("#f");
    const inner = `<!doctype html><html lang="en"><head><title>inner</title></head><body style="margin:0"><main><h1>Ghost HUD</h1><div id="stage"></div></main></body></html>`;
    await page.evaluate((html) => ((document.getElementById("f") as HTMLIFrameElement).srcdoc = html), inner);
    const handle = await (await page.waitForSelector("#f")).contentFrame();
    await handle!.waitForSelector("#stage", { state: "attached" });
    await handle!.addScriptTag({ content: bundle });
    const started = await handle!.evaluate(([src]) => window.griddleA11y.start(src!, "canvas2d"), [hudSource] as const);
    expect(started.diagnostics).toEqual([]);
    await expect(frame.getByRole("progressbar", { name: "Health" })).toHaveAttribute("aria-valuenow", "72");
    // The settings could not be saved or loaded (a sandboxed document has no storage), and nothing broke.
    expect(await handle!.evaluate(() => { try { return typeof localStorage; } catch { return "blocked"; } })).toBe("blocked");
  });
});
