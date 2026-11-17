/**
 * Code mode in real browsers (spec `editor-scripts`): CodeMirror loads only when the mode first opens, `.grd` text edits the scene,
 * a syntax error keeps the last valid scene and appears in the Problems panel, a new script component gets its fields from the
 * code (esbuild-wasm and the schema worker), and a script saved while the scene plays is hot-reloaded.
 *
 * The editor is built with Vite in memory and served from `http://griddle.test/` (see `server.ts`).
 * Run: `pnpm e2e --project=chromium e2e/editor/scripts.spec.ts`.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openEditor, serveEditor, type EditorHandle } from "./server";

test.use({ deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } });
// The first Code mode entry loads CodeMirror, and a build loads esbuild-wasm and the schema worker; Play loads Rapier.
test.setTimeout(240_000);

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

/** Replaces the whole text of the editor that has focus: select all, then one insert (what a paste does). */
async function replaceAll(page: Page, text: string): Promise<void> {
  await page.locator(".code-pane:not([hidden]) .cm-content").click();
  await page.keyboard.press("Control+A");
  await page.keyboard.insertText(text);
}

test.beforeEach(async ({ page }) => {
  await serveEditor(page);
  await openEditor(page);
});

test("CodeMirror, the TypeScript service and the workers load only when Code mode first opens", async ({ page }) => {
  const heavy = /CodeEditorHost|ts\.worker|schema\.worker|esbuild.*\.wasm/;
  const urls: string[] = [];
  page.on("request", (r) => void urls.push(r.url()));
  await page.waitForTimeout(1500);
  expect(urls.filter((u) => heavy.test(u))).toEqual([]);
  await page.keyboard.press("Alt+3");
  await expect(page.locator(".code-pane:not([hidden]) .cm-content")).toBeVisible({ timeout: 60_000 });
  expect(urls.some((u) => /CodeEditorHost/.test(u))).toBe(true);
  expect(await page.locator(".code-pane:not([hidden]) .cm-content").getAttribute("aria-label")).toBe("hud.grd source, editable");
  expect(await violations(page)).toEqual([]);
});

test("editing the .grd text edits the scene; a syntax error keeps the last valid scene and is listed in Problems", async ({ page }) => {
  const e = editor(page);
  await page.keyboard.press("Alt+3");
  await expect(page.locator(".code-pane:not([hidden]) .cm-content")).toBeVisible({ timeout: 60_000 });
  const text = await e.get((h) => h.doc.value.text());
  await replaceAll(page, text.replace("sprite moon at 6,6", "sprite moon at 9,9"));
  await expect.poll(() => e.get((h) => h.doc.value.text().includes("sprite moon at 9,9")), { timeout: 10_000 }).toBe(true);
  expect(await e.get((h) => h.doc.value.dirty.value)).toBe(true);
  // A broken edit: the document is as it was, and the Problems panel names the error and where it is.
  await replaceAll(page, text.replace("artboard Hud 96x64", "artboard Hud 96x"));
  await expect(page.locator(".problems-h")).toContainText(/[1-9]\d* error/, { timeout: 10_000 });
  expect(await e.get((h) => h.doc.value.text().includes("sprite moon at 9,9"))).toBe(true);
  await expect(page.locator(".problem").first()).toContainText(/hud\.grd:\d+:\d+/);
  // Clicking it puts the cursor on that line.
  await page.locator(".problem").first().click();
  await expect(page.locator(".code-pane:not([hidden]) .cm-activeLine")).toContainText("artboard Hud");
  // Back in the visual editor the scene is the valid one.
  await page.keyboard.press("Alt+1");
  expect(await e.get((h) => h.stage.value!.host.rectOf("moon")!.x)).toBe(9);
  await page.keyboard.press("Alt+3");
  expect(await violations(page)).toEqual([]);
});

test("a visual edit shows in the text", async ({ page }) => {
  const e = editor(page);
  await page.keyboard.press("Alt+3");
  await expect(page.locator(".code-pane:not([hidden]) .cm-content")).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => {
    // The stage's own move command, as a drag would make it.
    (window as unknown as { __griddle: { doc: { value: { run(l: string, o: unknown[]): boolean } } } }).__griddle.doc.value.run("Move moon", [{ t: "setProp", node: { owner: "Hud", id: "moon" }, key: "at", value: { t: "vec", x: 20, y: 21 } }]);
  });
  // The editor draws only the lines in view: go to the end of the file, where the node is.\n  await page.locator(".code-pane:not([hidden]) .cm-content").click();\n  await page.keyboard.press("Control+End");\n  await expect(page.locator(".code-pane:not([hidden]) .cm-content")).toContainText("sprite moon at 20,21");
  expect(await e.get((h) => h.doc.value.text().includes("sprite moon at 20,21"))).toBe(true);
});

test("a new script component: its fields come from the code, it goes on a node, and it hot-reloads while the scene plays", async ({ page }) => {
  const e = editor(page);
  await page.keyboard.press("Alt+3");
  await expect(page.locator(".code-pane:not([hidden]) .cm-content")).toBeVisible({ timeout: 60_000 });
  // File > New script component.
  await page.getByRole("button", { name: "File" }).click();
  await page.getByRole("menuitem", { name: "New script component" }).click();
  await page.getByRole("textbox", { name: "Component name" }).fill("Mover");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Mover.ts" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".code-pane:not([hidden]) .cm-content")).toContainText("export class Mover extends Component");
  expect(await e.get((h) => h.doc.value.text().includes('script "./scripts/Mover.ts"'))).toBe(true);
  // Add a field in the code: after the pause the build gives it to the inspector's registry.
  const src = await e.get((h) => h.project.value.scripts.value.get("scripts/Mover.ts")!.text);
  await replaceAll(page, src.replace("@field({ min: 0, max: 100 }) speed = 10;", "@field({ min: 0, max: 100 }) speed = 10;\n  @field({ min: 0, max: 9 }) bonus = 3;"));
  await expect.poll(() => e.get((h) => h.project.value.registry.value.get("Mover")?.fields.map((f) => f.key).join(",")), { timeout: 60_000 }).toBe("speed,bonus");
  // Put it on the moon from the visual editor and see the new field.
  await page.keyboard.press("Alt+1");
  await page.evaluate(() => {
    (window as unknown as { __griddle: { project: { value: { selection: { set(items: unknown[]): void } } } } }).__griddle.project.value.selection.set([{ kind: "node", owner: "Hud", id: "moon" }]);
  });
  await page.getByRole("button", { name: "+ Add component" }).click();
  await page.getByRole("menuitem", { name: /^Mover/ }).click();
  await expect(page.locator('[data-component="Mover"] [data-field="bonus"]')).toBeVisible();
  // Play, edit the script while it plays: the frame swaps the class (hot reload) and says so.
  await page.keyboard.press("Escape");
  await page.locator("#stage-panel").focus();
  await page.keyboard.press("Space");
  await page.waitForFunction(() => (window as unknown as { __griddle: EditorHandle }).__griddle.play.state.value === "playing", undefined, { timeout: 120_000 });
  await page.keyboard.press("Alt+3");
  await page.getByRole("tab", { name: "Mover.ts" }).click();
  const now = await e.get((h) => h.project.value.scripts.value.get("scripts/Mover.ts")!.text);
  await replaceAll(page, now.replace("speed = 10;", "speed = 11;"));
  await expect.poll(() => e.get((h) => h.play.diagnostics.value.some((d) => d.code === "script/reloaded" && d.message.includes("Mover.ts"))), { timeout: 60_000 }).toBe(true);
  // A runtime error names the line of the TypeScript.
  await replaceAll(page, now.replace(/\/\/ Runs every frame.*\n/, "throw new Error(\"boom\");\n"));
  await expect.poll(() => e.get((h) => h.play.diagnostics.value.some((d) => d.code === "core/script-error")), { timeout: 60_000 }).toBe(true);
  await expect(page.locator(".problem", { hasText: /Mover\.ts:\d+:\d+/ }).first()).toBeVisible();
});
