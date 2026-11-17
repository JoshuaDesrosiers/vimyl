/**
 * The editor shell in real browsers (spec `editor-shell`, task 12; requirements R1 to R9).
 *
 * Keyboard-only journeys: reaching the hierarchy with Tab, choosing a node, editing a field, adding a component from the
 * searchable menu, undo, switching mode, play and stop. The stage runs through the real runtime on WebGL2 at a whole zoom; the
 * play frame is a sandboxed iframe whose module scripts load with CORS; axe-core finds no violation in any state.
 *
 * The editor is built with Vite in memory and served from `http://griddle.test/` (see `server.ts`).
 * Run: `pnpm e2e --project=chromium e2e/editor`.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openEditor, serveEditor, type EditorHandle } from "./server";

test.use({ deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } });
// Playing loads the script compiler (esbuild-wasm), Rapier and the play frame; on a loaded machine that takes a while.
test.setTimeout(180_000);

const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

async function violations(page: Page): Promise<string[]> {
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ content: axeSource });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run(ctx: Document, o: object): Promise<{ violations: { id: string; nodes: { html: string; target: unknown[] }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.html.slice(0, 100)} @ ${JSON.stringify(n.target)}`).join(" | ")}`);
  });
}

const editor = (page: Page) => ({
  get: <T,>(fn: (e: EditorHandle) => T) => page.evaluate((src) => (new Function("e", `return (${src})(e)`) as (e: unknown) => unknown)((window as unknown as { __griddle: unknown }).__griddle), fn.toString()) as Promise<T>,
});

/** Presses Tab until the focused element satisfies `test`, at most `max` times. */
async function tabTo(page: Page, test: string, max = 80): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate((src) => (new Function("el", `return (${src})(el)`) as (e: Element | null) => boolean)(document.activeElement), test)) return;
  }
  throw new Error(`Tab never reached: ${test}`);
}

test.beforeEach(async ({ page }) => {
  await serveEditor(page);
  await openEditor(page);
});

test("the stage draws the artboard through the real runtime at a whole zoom, and the layout matches the mockup", async ({ page }) => {
  const e = editor(page);
  const info = await e.get((h) => ({ scale: h.stage.value!.host.player!.scale, kind: h.stage.value!.host.player!.kind, zoom: h.stage.value!.model.view.value.zoom }));
  expect(info.kind).toBe("webgl2");
  expect(Number.isInteger(info.scale)).toBe(true);
  expect(info.scale).toBe(info.zoom);
  const canvas = page.locator("#stage-panel canvas").first();
  expect(await canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height, getComputedStyle(c).imageRendering])).toEqual([96 * info.scale, 64 * info.scale, "pixelated"]);
  for (const sel of ["header.titlebar", ".toolbar", "aside[aria-label='Project']", "section[aria-label='Scene']", "aside[aria-label='Inspector']", "footer.status"]) await expect(page.locator(sel)).toBeVisible();
  const cols = await page.evaluate(() => [document.querySelector("aside[aria-label='Project']")!.getBoundingClientRect().width, document.querySelector("aside[aria-label='Inspector']")!.getBoundingClientRect().width]);
  expect(cols[0]).toBeGreaterThanOrEqual(260);
  expect(cols[1]).toBeGreaterThanOrEqual(315);
  expect(await page.locator("header.titlebar").evaluate((h) => h.getBoundingClientRect().height)).toBe(34);
  expect(await page.locator("footer.status").evaluate((h) => h.getBoundingClientRect().height)).toBe(26);
});

test("keyboard only: tab to the hierarchy, choose a node, edit a field, undo, add a component, change mode", async ({ page }) => {
  const e = editor(page);
  await tabTo(page, "(el) => el && el.getAttribute('role') === 'treeitem'");
  expect(await page.evaluate(() => document.activeElement!.getAttribute("aria-level"))).toBe("1");
  // Arrow down to the ghost: camera main, floor, moon, entities, ghost.
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
  expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.treeId)).toBe("ghost");
  expect(await e.get((h) => (h.project.value.selection.items.value as { id: string }[]).map((i) => i.id))).toEqual(["ghost"]);
  await expect(page.locator("[data-component='PlayerController']")).toBeVisible();

  await tabTo(page, "(el) => el && el.getAttribute('aria-label') === 'speed'");
  await page.keyboard.press("Control+A");
  await page.keyboard.type("77");
  await page.keyboard.press("Enter");
  expect(await e.get((h) => h.doc.value.text().includes("PlayerController { speed: 77 }"))).toBe(true);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Control+Z");
  expect(await e.get((h) => h.doc.value.dirty.value)).toBe(false);

  await tabTo(page, "(el) => el && el.textContent === '+ Add component'");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "Add component" })).toBeVisible();
  await page.keyboard.type("outline");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await e.get((h) => h.doc.value.text().includes("sprite ghost at 10,42 {"))).toBe(true);
  await expect(page.locator("[data-component='Outline']")).toBeVisible();
  expect(await page.evaluate(() => document.activeElement!.textContent)).toBe("+ Add component");

  await page.keyboard.press("Alt+3");
  expect(await e.get((h) => h.layout.mode.value)).toBe("code");
  await expect(page.locator(".code-view")).toBeVisible();
  await page.keyboard.press("Alt+1");
  expect(await e.get((h) => h.layout.mode.value)).toBe("design");
  expect(await e.get((h) => (h.project.value.selection.items.value as unknown[]).length)).toBe(1);
});

test("splitters resize with the keyboard and the sizes persist across a reload", async ({ page }) => {
  const left = page.getByRole("separator", { name: "Resize left panel" });
  await left.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  expect(await left.getAttribute("aria-valuenow")).toBe("280");
  const width = await page.locator("aside[aria-label='Project']").evaluate((a) => Math.round(a.getBoundingClientRect().width));
  expect(width).toBeGreaterThanOrEqual(278);
  await page.reload();
  await page.waitForSelector("[role=tree]");
  expect(await page.getByRole("separator", { name: "Resize left panel" }).getAttribute("aria-valuenow")).toBe("280");
});

test("click selects on the stage, a drag moves in whole pixels as one undo step, and Ctrl+Z puts it back", async ({ page }) => {
  const e = editor(page);
  const point = async (ax: number, ay: number) => {
    const v = await e.get((h) => h.stage.value!.model.view.value);
    const r = await page.locator("#stage-panel").evaluate((el) => {
      const b = el.getBoundingClientRect();
      return { left: b.left, top: b.top };
    });
    return { x: r.left + (v.panX + (ax + 0.5) * v.zoom) / v.dpr, y: r.top + (v.panY + (ay + 0.5) * v.zoom) / v.dpr, zoom: v.zoom / v.dpr };
  };
  const p = await point(16, 48);
  await page.mouse.click(p.x, p.y);
  expect(await e.get((h) => (h.project.value.selection.items.value as { id: string }[]).map((i) => i.id))).toEqual(["ghost"]);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 3 * p.zoom, p.y - 2 * p.zoom, { steps: 6 });
  await page.mouse.up();
  expect(await e.get((h) => h.doc.value.text().includes("sprite ghost at 13,40"))).toBe(true);
  expect(await e.get((h) => h.stage.value!.host.rectOf("ghost"))).toEqual({ x: 13, y: 40, w: 12, h: 12 });
  await page.keyboard.press("Control+Z");
  expect(await e.get((h) => h.doc.value.dirty.value)).toBe(false);
  expect(await e.get((h) => h.stage.value!.host.rectOf("ghost"))).toEqual({ x: 10, y: 42, w: 12, h: 12 });
});

test("zoom keeps whole device pixels: the buttons, Fit and Ctrl+wheel", async ({ page }) => {
  const zoom = () => page.locator("[data-testid=zoom]").textContent();
  const start = await zoom();
  await page.getByRole("button", { name: "Zoom in" }).click();
  expect(Number.parseInt((await zoom())!, 10)).toBe(Number.parseInt(start!, 10) + 100);
  await page.getByRole("button", { name: "Fit" }).click();
  expect(await zoom()).toBe(start);
  const box = (await page.locator("#stage-panel").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  expect(Number.parseInt((await zoom())!, 10)).toBe(Number.parseInt(start!, 10) + 100);
  const canvas = page.locator("#stage-panel canvas").first();
  const [w, scale] = await canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.width / 96]);
  expect(w % 96).toBe(0);
  expect(Number.isInteger(scale)).toBe(true);
});

test("play runs the scene in a sandboxed frame; Space plays, Escape stops, and the document is exactly as before", async ({ page }) => {
  const e = editor(page);
  const before = await e.get((h) => h.doc.value.text());
  await page.locator("#stage-panel").focus();
  await page.keyboard.press("Space");
  await expect(page.locator("[data-testid=play-frame]")).toBeVisible({ timeout: 60_000 });
  const frame = page.locator("[data-testid=play-frame]");
  expect(await frame.getAttribute("sandbox")).toBe("allow-scripts");
  await page.waitForFunction(() => (window as unknown as { __griddle: EditorHandle }).__griddle.play.state.value === "playing", undefined, { timeout: 60_000 });
  await expect(page.locator("[data-testid=run-state]")).toContainText("playing");
  await expect(page.locator("[data-testid=run-state]")).toContainText("Hud_Logic: idle");
  // The frame has an opaque origin: it cannot read the editor.
  const fh = page.frameLocator("[data-testid=play-frame]");
  await expect(fh.locator("canvas")).toBeVisible();
  const reach = await page.frames().find((f) => f !== page.mainFrame())!.evaluate(() => {
    try {
      return typeof window.parent.document.title;
    } catch {
      return "blocked";
    }
  });
  expect(reach).toBe("blocked");
  // Edits made while playing are live, and dropped on Stop.
  await page.getByRole("button", { name: "Keep changes" }).waitFor();
  await page.locator("[aria-label='hp']").first().fill("20");
  await page.locator("[aria-label='hp']").first().press("Enter");
  await expect(page.locator("[data-testid=run-state]")).toContainText("Hud_Logic: low", { timeout: 10_000 });
  // Escape inside a field cancels the edit; on the stage it stops the scene.
  await page.locator("#stage-panel").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-testid=play-frame]")).toHaveCount(0);
  expect(await e.get((h) => h.play.state.value)).toBe("stopped");
  expect(await e.get((h) => h.doc.value.text())).toBe(before);
  expect(await e.get((h) => h.doc.value.dirty.value)).toBe(false);
});

test("axe-core finds no violation: at start, with a node selected, with the add menu open, in every mode, and playing", async ({ page }) => {
  expect(await violations(page)).toEqual([]);
  await page.locator("[data-tree-id='ghost']").click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole("button", { name: "+ Add component" }).click();
  expect(await violations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Animate" }).click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole("button", { name: "Code" }).click();
  expect(await violations(page)).toEqual([]);
  await page.getByRole("button", { name: "Design" }).click();
  await page.getByRole("button", { name: "File" }).click();
  expect(await violations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Play" }).first().click();
  await page.waitForFunction(() => (window as unknown as { __griddle: EditorHandle }).__griddle.play.state.value === "playing", undefined, { timeout: 60_000 });
  expect(await violations(page)).toEqual([]);
});

test("focus is always visible: a dashed outline on every kind of control", async ({ page }) => {
  for (const sel of ["button:has-text('Design')", "[data-tree-id='ghost']", "[role=separator]"]) {
    await page.locator(sel).first().focus();
    const o = await page.locator(sel).first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.outlineStyle, width: s.outlineWidth };
    });
    expect(o.style, sel).toBe("dashed");
  }
});

test("prefers-reduced-motion: the pip does not blink and the selection outline does not march", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await page.waitForSelector("[role=tree]");
  await page.locator("[data-tree-id='ghost']").click();
  const draw = async () => page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>(".stage-overlay")!;
    return c.toDataURL();
  });
  const a = await draw();
  await page.waitForTimeout(600);
  expect(await draw()).toBe(a);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector(".pip")!).animationName)).toBe("none");
});
