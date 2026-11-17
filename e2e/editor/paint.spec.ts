/**
 * Painting in real browsers (spec `editor-paint`).
 *
 * The editor is built in memory and served from `http://griddle.test/` (see `server.ts`). The tests paint on the stage with the
 * real pointer and keyboard on WebGL2 and read the pixels back from the real backend, and check that the colorblind preview pass
 * computes in the shader exactly what its CPU twin and the editor's reference compute.
 *
 * Run: `pnpm e2e --project=chromium e2e/editor/paint.spec.ts`.
 */
import { expect, test, type Page } from "@playwright/test";
import { encodePng, rgbaOf } from "../../apps/editor/src/import/test-files";
import { openEditor, serveEditor } from "./server";

test.use({ deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } });
test.setTimeout(120_000);

test.beforeEach(async ({ page }) => {
  await serveEditor(page);
  await openEditor(page);
});

/** The page's editor object, reduced to what these tests read. */
interface Handle {
  tool: { value: string };
  paint: { color: { value: string | null }; cursor: { value: { x: number; y: number } | null } };
  doc: { value: { text(): string; dirty: { value: boolean } } };
  play: { state: { value: string } };
  stage: {
    value: {
      model: { reserve: { value: number }; view: { value: { zoom: number; panX: number; panY: number; dpr: number } }; vision: { value: string }; fx: { value: boolean } };
      host: { player: { backend: { readNative(out: Uint32Array): void; kind: string }; scene: { width: number; height: number } } };
      idle(): Promise<void>;
      paint: object | null;
    };
  };
}

/**
 * Waits until the painting code is loaded and the paint panels are up (both load the first time a paint tool is chosen, so they are
 * not in the first load). The stage then fits the artboard beside the panels, so wait for that too before reading where a pixel is.
 */
async function paintReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const s = (window as unknown as { __griddle: Handle }).__griddle.stage.value;
    return s.paint !== null && s.model.reserve.value > 0;
  });
  await page.locator(".paint-dock").waitFor();
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** Where artboard pixel `(x, y)` is on the page, at its center. */
async function pixelAt(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ([px, py]) => {
      const e = (window as unknown as { __griddle: Handle }).__griddle;
      const v = e.stage.value.model.view.value;
      const r = document.querySelector("#stage-panel")!.getBoundingClientRect();
      return { x: r.left + (v.panX + px! * v.zoom + v.zoom / 2) / v.dpr, y: r.top + (v.panY + py! * v.zoom + v.zoom / 2) / v.dpr };
    },
    [x, y],
  );
}

test("paint with the pencil: the pointer paints the source sprite, the stage shows it, Ctrl+Z takes it back", async ({ page }) => {
  await page.locator("button[aria-label='Pencil tool']").click();
  await paintReady(page);
  const before = await page.evaluate(() => (window as unknown as { __griddle: Handle }).__griddle.doc.value.text());
  const spot = await pixelAt(page, 13, 45);
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  const next = await pixelAt(page, 16, 45);
  await page.mouse.move(next.x, next.y, { steps: 6 });
  await page.mouse.up();
  const after = await page.evaluate(() => (window as unknown as { __griddle: Handle }).__griddle.doc.value.text());
  // The first opaque palette color is k: sprite pixels 3 to 6 of row 3 of the ghost's first frame.
  expect(after).toContain(".kwkkkkkwwk.");
  expect(after).not.toBe(before);
  // The runtime drew it: read the native frame back from the WebGL2 backend.
  const pixels = await page.evaluate(() => {
    const e = (window as unknown as { __griddle: Handle }).__griddle;
    const p = e.stage.value.host.player;
    const out = new Uint32Array(p.scene.width * p.scene.height);
    p.backend.readNative(out);
    return { kind: p.backend.kind, painted: [13, 14, 15, 16].map((x) => out[45 * p.scene.width + x]!), beside: out[45 * p.scene.width + 12]! };
  });
  expect(pixels.kind).toBe("webgl2");
  expect(new Set(pixels.painted).size).toBe(1);
  expect(pixels.painted[0]).not.toBe(pixels.beside);
  await page.keyboard.press("Control+Z");
  expect(await page.evaluate(() => (window as unknown as { __griddle: Handle }).__griddle.doc.value.text())).toBe(before);
});

test("keyboard only: B chooses the pencil, arrows move the pixel cursor, Space paints and does not play", async ({ page }) => {
  await page.locator("#stage-panel").focus();
  await page.keyboard.press("b");
  expect(await page.evaluate(() => (window as unknown as { __griddle: Handle }).__griddle.tool.value)).toBe("pencil");
  await paintReady(page);
  await page.keyboard.press("2");
  expect(await page.evaluate(() => (window as unknown as { __griddle: Handle }).__griddle.paint.color.value)).toBe("s");
  await page.evaluate(() => void ((window as unknown as { __griddle: Handle }).__griddle.paint.cursor.value = { x: 12, y: 45 }));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  const state = await page.evaluate(() => {
    const e = (window as unknown as { __griddle: Handle }).__griddle;
    return { play: e.play.state.value, cursor: e.paint.cursor.value, text: e.doc.value.text() };
  });
  expect(state.play).toBe("stopped");
  expect(state.cursor).toEqual({ x: 13, y: 45 });
  expect(state.text).toContain(".kwskwwkwwk.");
});

test("the source editor shows the selected sprite and paints it; nine-slice guides are sliders", async ({ page }) => {
  await page.locator("button[aria-label='Pencil tool']").click();
  await paintReady(page);
  const spot = await pixelAt(page, 40, 6);
  await page.mouse.click(spot.x, spot.y);
  const dock = page.locator(".asset-ed");
  await expect(dock).toContainText("panel source");
  const left = dock.getByRole("slider", { name: "Left margin" });
  await expect(left).toHaveAttribute("aria-valuenow", "2");
  await left.focus();
  await page.keyboard.press("ArrowRight");
  await expect(left).toHaveAttribute("aria-valuenow", "3");
  expect(await page.evaluate(() => (window as unknown as { __griddle: Handle }).__griddle.doc.value.text())).toContain("nineslice panel { top 2 right 2 bottom 2 left 3");
});

test("the colorblind preview pass: the shader on WebGL2 computes what the editor's reference computes, for every mode", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const e = (window as unknown as { __griddle: Handle }).__griddle;
    const model = e.stage.value.model;
    // The player is replaced when the first mode is chosen (the stage rebuilds with the preview wrapper), so it is read each time.
    const read = (): Uint32Array => {
      const p = e.stage.value.host.player;
      const out = new Uint32Array(p.scene.width * p.scene.height);
      p.backend.readNative(out);
      return out;
    };
    const settle = async (): Promise<void> => {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      await e.stage.value.idle();
    };
    const M: Record<string, number[]> = {
      protanopia: [581, 443, 0, 571, 453, 0, 0, 248, 776],
      deuteranopia: [640, 384, 0, 717, 307, 0, 0, 307, 717],
      tritanopia: [973, 51, 0, 0, 443, 581, 0, 486, 538],
    };
    const sim = (mode: string, c: number): number => {
      const m = M[mode]!;
      const r = c & 255;
      const g = (c >>> 8) & 255;
      const b = (c >>> 16) & 255;
      return (((c & 0xff000000) | ((((r * m[6]! + g * m[7]! + b * m[8]! + 512) >> 10) << 16) | (((r * m[3]! + g * m[4]! + b * m[5]! + 512) >> 10) << 8) | ((r * m[0]! + g * m[1]! + b * m[2]! + 512) >> 10))) >>> 0);
    };
    const normal = read();
    const out: Record<string, number> = {};
    for (const mode of ["protanopia", "deuteranopia", "tritanopia"]) {
      model.vision.value = mode;
      await settle();
      const got = read();
      let wrong = 0;
      let changed = 0;
      for (let i = 0; i < got.length; i++) {
        if (got[i] !== sim(mode, normal[i]!)) wrong++;
        if (got[i] !== normal[i]) changed++;
      }
      out[mode] = wrong;
      out[`${mode}Changed`] = changed;
    }
    model.vision.value = "none";
    await settle();
    const back = read();
    out["restored"] = back.every((v, i) => v === normal[i]) ? 1 : 0;
    return out;
  });
  expect(result["protanopia"]).toBe(0);
  expect(result["deuteranopia"]).toBe(0);
  expect(result["tritanopia"]).toBe(0);
  expect(result["protanopiaChanged"]).toBeGreaterThan(100);
  expect(result["restored"]).toBe(1);
});

test("importing a PNG runs in a worker, adds a sprite with a palette to the file, and one Ctrl+Z takes it back", async ({ page }) => {
  const workers: string[] = [];
  page.on("worker", (w) => workers.push(w.url()));
  const before = await page.evaluate(() => (window as unknown as { __griddle: Handle }).__griddle.doc.value.text());
  // Two colors the HUD palette does not have, so the import makes a palette of its own.
  const png = Buffer.from(encodePng(3, 2, rgbaOf([[[10, 20, 30, 255], [200, 210, 220, 255], [0, 0, 0, 0]], [[200, 210, 220, 255], [10, 20, 30, 255], [10, 20, 30, 255]]])));
  await page.setInputFiles("input[aria-label='Files to import']", { name: "blob.png", mimeType: "image/png", buffer: png });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __griddle: Handle }).__griddle.doc.value.text().includes("sprite blob 3x2 palette=blob_palette"))).toBe(true);
  expect(workers.some((u) => u.includes("import.worker"))).toBe(true);
  await expect(page.getByText("blob_palette", { exact: false }).first()).toBeVisible();
  await page.locator("#stage-panel").focus();
  await page.keyboard.press("Control+Z");
  expect(await page.evaluate(() => (window as unknown as { __griddle: Handle }).__griddle.doc.value.text())).toBe(before);
});
