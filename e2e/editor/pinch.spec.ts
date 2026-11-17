/**
 * Pinch zoom on the stage (owner report, round 2): pinching on the stage zoomed the stage and also the browser's page.
 *
 * - `ctrl` + wheel is how a trackpad pinch arrives. The stage's wheel listener is not passive and cancels it, so the browser
 *   keeps its page zoom to itself; a `ctrl` + wheel anywhere else is left to the browser (keyboard zoom and WCAG 1.4.4 untouched).
 * - A two-finger touch pinch zooms the stage in whole steps and two fingers dragging pan it (Chromium: real touch events through
 *   the DevTools protocol).
 *
 * Run: `pnpm e2e --project=chromium e2e/editor/pinch.spec.ts`.
 */
import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { openEditor, serveEditor } from "./server";

test.use({ deviceScaleFactor: 1, viewport: { width: 1440, height: 900 }, hasTouch: true });
test.setTimeout(120_000);

test.beforeEach(async ({ page }) => {
  await serveEditor(page);
  await openEditor(page);
});

const view = (page: Page) =>
  page.evaluate(() => {
    const h = (window as unknown as { __griddle: { stage: { value: { model: { view: { value: { zoom: number; panX: number; panY: number } } } } } } }).__griddle;
    const v = h.stage.value.model.view.value;
    return { zoom: v.zoom, panX: v.panX, panY: v.panY };
  });

/** Records, for every wheel event that reaches `window`, whether something already cancelled it (the stage's listener runs first). */
async function watchWheel(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __wheels: { target: string; prevented: boolean; ctrl: boolean }[] };
    w.__wheels = [];
    window.addEventListener(
      "wheel",
      (e) => w.__wheels.push({ target: (e.target as HTMLElement).closest("#stage-panel") ? "stage" : "other", prevented: e.defaultPrevented, ctrl: e.ctrlKey }),
      { passive: true },
    );
  });
}
const wheels = (page: Page) => page.evaluate(() => (window as unknown as { __wheels: { target: string; prevented: boolean; ctrl: boolean }[] }).__wheels);

test("ctrl+wheel on the stage zooms the stage and is cancelled, so the page does not zoom; elsewhere it is left to the browser", async ({ page }) => {
  await watchWheel(page);
  const box = (await page.locator("#stage-panel").boundingBox())!;
  const before = await view(page);
  const vv = await page.evaluate(() => ({ scale: window.visualViewport!.scale, dpr: window.devicePixelRatio, w: document.documentElement.clientWidth }));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  // A trackpad pinch is a stream of small ctrl+wheel events: they add up to whole steps and every one is cancelled.
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, -4);
  await page.mouse.move(box.x + 10, box.y + box.height - 10);
  await page.mouse.wheel(0, 120);
  await page.keyboard.up("Control");
  const after = await view(page);
  expect(after.zoom).not.toBe(before.zoom);
  expect(Number.isInteger(after.zoom)).toBe(true);
  const onStage = (await wheels(page)).filter((w) => w.target === "stage");
  expect(onStage.length).toBeGreaterThanOrEqual(22);
  expect(onStage.every((w) => w.ctrl && w.prevented)).toBe(true);
  expect(await page.evaluate(() => ({ scale: window.visualViewport!.scale, dpr: window.devicePixelRatio, w: document.documentElement.clientWidth }))).toEqual(vv);

  // Outside the stage ctrl+wheel is not the stage's: nothing cancels it there.
  const inspector = (await page.locator("aside[aria-label='Inspector']").boundingBox())!;
  await page.mouse.move(inspector.x + 20, inspector.y + 20);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  const other = (await wheels(page)).filter((w) => w.target === "other" && w.ctrl);
  expect(other.length).toBeGreaterThan(0);
  expect(other.every((w) => !w.prevented)).toBe(true);
  expect((await view(page)).zoom).toBe(after.zoom);
});

test("a plain wheel on the stage is not cancelled", async ({ page }) => {
  await watchWheel(page);
  const box = (await page.locator("#stage-panel").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 100);
  const ws = (await wheels(page)).filter((w) => w.target === "stage");
  expect(ws.length).toBeGreaterThan(0);
  expect(ws.every((w) => !w.prevented)).toBe(true);
});

test("the stage turns the browser's touch gestures off, and keyboard zoom of the page is untouched", async ({ page }) => {
  const css = await page.evaluate(() => {
    const el = document.querySelector("#stage-panel")!;
    return [getComputedStyle(el).touchAction, getComputedStyle(el.querySelector("canvas")!).touchAction, getComputedStyle(document.body).touchAction];
  });
  expect(css[0]).toBe("none");
  expect(css[1]).toBe("none");
  expect(css[2]).not.toBe("none");
  // Keyboard zoom: on the stage `Ctrl +` zooms the stage; everywhere else it is not cancelled, so the browser zooms the page.
  const cancelled = (selector: string) =>
    page.evaluate((sel) => {
      const e = new KeyboardEvent("keydown", { key: "+", ctrlKey: true, bubbles: true, cancelable: true });
      document.querySelector(sel)!.dispatchEvent(e);
      return e.defaultPrevented;
    }, selector);
  expect(await cancelled("aside[aria-label='Inspector']")).toBe(false);
  expect(await cancelled("header.titlebar")).toBe(false);
  expect(await cancelled("#stage-panel")).toBe(true);
});

async function touch(cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number; id: number }[]): Promise<void> {
  await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id })) });
}

test("a two-finger pinch zooms the stage in whole steps around the pinch, and two fingers dragging pan it", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "touch events are sent through the DevTools protocol");
  const cdp = await page.context().newCDPSession(page);
  const box = (await page.locator("#stage-panel").boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const start = await view(page);
  const docBefore = await page.evaluate(() => (window as unknown as { __griddle: { doc: { value: { text(): string } } } }).__griddle.doc.value.text());

  // Spread: 120 px apart to 240 px apart doubles the zoom.
  await touch(cdp, "touchStart", [{ x: cx - 60, y: cy, id: 1 }, { x: cx + 60, y: cy, id: 2 }]);
  for (let i = 1; i <= 6; i++) await touch(cdp, "touchMove", [{ x: cx - 60 - i * 10, y: cy, id: 1 }, { x: cx + 60 + i * 10, y: cy, id: 2 }]);
  const zoomed = await view(page);
  expect(Number.isInteger(zoomed.zoom)).toBe(true);
  expect(zoomed.zoom).toBe(Math.min(48, start.zoom * 2));

  // Both fingers move 40 px left and 30 px up: the view pans with them, the zoom stays.
  await touch(cdp, "touchMove", [{ x: cx - 120 - 40, y: cy - 30, id: 1 }, { x: cx + 120 - 40, y: cy - 30, id: 2 }]);
  await touch(cdp, "touchEnd", []);
  const panned = await view(page);
  expect(panned.zoom).toBe(zoomed.zoom);
  expect(panned.panX - zoomed.panX).toBe(-40);
  expect(panned.panY - zoomed.panY).toBe(-30);

  // The pinch changed the view only: the document is as it was, and the page did not zoom.
  expect(await page.evaluate(() => (window as unknown as { __griddle: { doc: { value: { text(): string } } } }).__griddle.doc.value.text())).toBe(docBefore);
  expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1);
});
