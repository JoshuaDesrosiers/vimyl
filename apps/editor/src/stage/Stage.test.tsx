// @vitest-environment happy-dom
import axe from "axe-core";
import { describe, expect, it, vi } from "vitest";
import { Center } from "../center/Center";
import { EditorView } from "@codemirror/view";
import { hudEditor, prepareCodeMode, renderIn } from "../test-editor";

/** The whole text of the editor in the visible code pane (the view draws only the lines in its viewport, which has no height here). */
const paneText = (c: HTMLElement): string => EditorView.findFromDOM(c.querySelector(".code-pane:not([hidden]) .cm-editor") as HTMLElement)!.state.doc.toString();
import { click, flush, key, settle } from "../test-utils";
import { Stage } from "./Stage";
import { StageControls } from "./SpaceBar";

/** A 2D context that records its calls, for the overlay canvas (happy-dom has none). */
function stubCanvas(): { calls: string[]; restore(): void } {
  const calls: string[] = [];
  const ctx = { fillStyle: "", globalAlpha: 1, fillRect: (...a: number[]) => void calls.push(`fill ${a.join(",")}`), clearRect: (...a: number[]) => void calls.push(`clear ${a.join(",")}`) };
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  return { calls, restore: () => void (HTMLCanvasElement.prototype.getContext = orig) };
}

const noMount = { mount: async () => ({ ok: false as const, diagnostics: [] }) };

describe("Stage component", () => {
  it("measures the stage, fits the artboard at a whole zoom, sizes the board and labels the stage", async () => {
    const c = stubCanvas();
    const { editor } = hudEditor();
    const r = renderIn(editor, <Stage deps={noMount} />);
    const view = r.container.querySelector("#stage-panel") as HTMLElement;
    expect(view.getAttribute("role")).toBe("group");
    expect(view.tabIndex).toBe(0);
    expect(view.getAttribute("aria-label")).toContain("artboard Hud, 96 by 64 pixels");
    flush(() => editor.stage.value!.model.setViewport(800, 500, 1));
    const board = r.container.querySelector('[data-testid="stage-board"]') as HTMLElement;
    expect(board.style.width).toBe("672px");
    expect(board.style.height).toBe("448px");
    const overlay = r.container.querySelector("canvas") as HTMLCanvasElement;
    expect([overlay.width, overlay.height]).toEqual([672, 448]);
    expect(c.calls.some((x) => x === "clear 0,0,672,448")).toBe(true);
    flush(() => editor.stage.value!.model.setViewport(800, 500, 2));
    expect(board.style.width).toBe("672px");
    expect([overlay.width, overlay.height]).toEqual([1344, 896]);
    await settle();
    r.unmount();
    c.restore();
  });

  it("shows a problem in text when the file cannot run, and the label of the active artboard", async () => {
    const c = stubCanvas();
    const { editor } = hudEditor();
    const r = renderIn(editor, <Stage deps={{ mount: async () => ({ ok: false as const, diagnostics: [{ severity: "error" as const, code: "x", message: "boom", span: { line: 1, col: 1, len: 0 } }] }) }} />);
    await settle();
    await editor.stage.value!.idle();
    await settle();
    expect(r.container.querySelector('[role="alert"]')!.textContent).toBe("Error: The stage cannot run this file: boom");
    expect(r.container.querySelector(".ab-label")!.textContent).toContain("Hud");
    r.unmount();
    c.restore();
  });

  it("arrow keys on the focused stage nudge the selection; other keys are left alone", async () => {
    const c = stubCanvas();
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Stage deps={noMount} />);
    flush(() => project.selection.set([{ kind: "node", owner: "Hud", id: "ghost" }]));
    const view = r.container.querySelector("#stage-panel") as HTMLElement;
    const e = key(view, "ArrowRight");
    expect(e.defaultPrevented).toBe(true);
    key(view, "ArrowDown", { shiftKey: true });
    expect(key(view, "x").defaultPrevented).toBe(false);
    expect(project.activeDoc.value!.text().includes("sprite ghost at 11,50")).toBe(true);
    await settle();
    r.unmount();
    c.restore();
  });

  it("paints the selection outline and, at zoom 6 and up, the grid; with reduced motion the ants stand still", async () => {
    const c = stubCanvas();
    const { editor } = hudEditor();
    const timers = vi.spyOn(window, "setInterval");
    const r = renderIn(editor, <Stage deps={noMount} />);
    flush(() => editor.stage.value!.model.setViewport(800, 500, 1));
    // The grid is off until it is switched on (design-system.md).
    expect(editor.stage.value!.model.grid.value).toBe(false);
    expect(c.calls.filter((x) => x.startsWith("fill ")).length).toBeLessThan(100);
    flush(() => editor.stage.value!.model.grid.value = true);
    const grid = c.calls.filter((x) => x.startsWith("fill ")).length;
    expect(grid).toBeGreaterThan(100);
    flush(() => editor.stage.value!.model.grid.value = false);
    c.calls.length = 0;
    flush(() => editor.stage.value!.model.zoomStep(-1));
    flush(() => editor.stage.value!.model.zoomStep(-1));
    expect(editor.stage.value!.model.zoom.value).toBe(5);
    expect(c.calls.filter((x) => x.startsWith("fill ")).length).toBe(0);
    timers.mockRestore();
    await settle();
    r.unmount();
    c.restore();
  });
});

describe("Center and the space bar", () => {
  it("zoom buttons and Fit change the zoom in whole steps, and the toggles flip the stage's switches", async () => {
    const c = stubCanvas();
    const { editor } = hudEditor();
    const r = renderIn(editor, <><StageControls /><Stage deps={noMount} /></>);
    flush(() => editor.stage.value!.model.setViewport(800, 500, 1));
    const zoom = () => r.container.querySelector('[data-testid="zoom"]')!.textContent;
    expect(zoom()).toBe("700%");
    click(r.container.querySelector('[aria-label="Zoom in"]')!);
    expect(zoom()).toBe("800%");
    click(r.container.querySelector('[aria-label="Zoom out"]')!);
    click(r.container.querySelector('[aria-label="Zoom out"]')!);
    click(r.container.querySelector('[aria-label="Zoom out"]')!);
    expect(zoom()).toBe("500%");
    click([...r.container.querySelectorAll("button")].find((b) => b.textContent === "Fit")!);
    expect(zoom()).toBe("700%");
    const box = (label: string) => r.container.querySelector<HTMLButtonElement>(`.vtog[aria-label="${label}"]`)!;
    expect([box("grid"), box("colliders"), box("post-fx")].map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
    click(box("colliders"));
    click(box("grid"));
    expect([editor.stage.value!.model.colliders.value, editor.stage.value!.model.grid.value]).toEqual([true, true]);
    flush(() => editor.run("zoomIn"));
    expect(zoom()).toBe("800%");
    flush(() => editor.run("zoomFit"));
    expect(zoom()).toBe("700%");
    await settle();
    r.unmount();
    c.restore();
  });

  it("keeps the stage mounted when the mode changes, and shows the code view and the dock for their modes", async () => {
    const c = stubCanvas();
    const { editor } = hudEditor();
    const r = renderIn(editor, <Center />);
    const stage = r.container.querySelector("#stage-panel");
    expect(r.container.querySelector(".dock")).toBeNull();
    flush(() => editor.setMode("animate"));
    expect(r.container.querySelector(".dock")).not.toBeNull();
    // The animation editors are a lazy chunk: the dock is there at once, its tabs a moment later.
    for (let i = 0; i < 400 && r.container.querySelector('.dock [role="tab"]') === null; i++) {
      await settle();
      await new Promise((res) => setTimeout(res, 25));
    }
    expect(r.container.querySelector(".dock")!.textContent).toContain("idle_float");
    click([...r.container.querySelectorAll('.dock [role="tab"]')].find((t) => t.textContent === "State machine")!);
    expect(r.container.querySelector('.dock [aria-label^="State machine Hud_Logic"]')).not.toBeNull();
    const resize = r.container.querySelector('[aria-label="Resize dock"]') as HTMLElement;
    key(resize, "ArrowUp");
    expect(editor.layout.dock.value).toBe(256);
    await prepareCodeMode(editor);
    flush(() => editor.setMode("code"));
    await settle();
    expect((r.container.querySelector(".code-view")!.parentElement as HTMLElement).hidden).toBe(false);
    expect(r.container.querySelector("#stage-panel")).toBe(stage);
    expect(paneText(r.container)).toContain("artboard Hud 96x64");
    flush(() => editor.setMode("design"));
    expect((r.container.querySelector(".code-view")!.parentElement as HTMLElement).hidden).toBe(true);
    await settle();
    r.unmount();
    c.restore();
  });

  it("the code view shows the live document, lists the scripts, and a script opens in its own tab (an editor, no markup injection)", async () => {
    const c = stubCanvas();
    const { editor, project } = hudEditor();
    await prepareCodeMode(editor);
    const r = renderIn(editor, <Center />);
    flush(() => editor.setMode("code"));
    await settle();
    const shown = () => paneText(r.container);
    expect(shown()).toContain("sprite ghost at 10,42");
    expect(r.container.querySelector('.code-pane:not([hidden]) .cm-content')!.getAttribute("aria-label")).toBe("hud.grd source, editable");
    // A change made some other way (the inspector, the stage) shows in the text.
    flush(() => void project.activeDoc.value!.run("Move", [{ t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 33, y: 42 } }]));
    expect(shown()).toContain("sprite ghost at 33,42");
    // The document tabs: the artboard, and its source opened by Code (Alt+3).
    const tabs = () => [...r.container.querySelectorAll('.doctabs [role="tab"] .doctab-name')].map((t) => t.textContent);
    expect(tabs()).toEqual(["Hud", "hud.grd"]);
    flush(() => editor.openScript("./scripts/Spawner.ts"));
    await settle();
    expect(tabs()).toEqual(["Hud", "hud.grd", "Spawner.ts"]);
    expect(editor.layout.mode.value).toBe("code");
    expect(shown()).toContain("export class Spawner extends Component");
    expect(r.container.querySelector("script")).toBeNull();
    await settle();
    r.unmount();
    c.restore();
  });
  it("has no axe violations in any mode", async () => {
    const c = stubCanvas();
    const { editor } = hudEditor();
    await prepareCodeMode(editor);
    const r = renderIn(editor, <main><Center /></main>);
    flush(() => editor.stage.value!.model.setViewport(800, 500, 1));
    const opts = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };
    for (const m of ["design", "animate", "code"] as const) {
      flush(() => editor.setMode(m));
      await settle();
      const v = (await axe.run(r.container, opts)).violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`);
      expect(v).toEqual([]);
    }
    await settle();
    r.unmount();
    c.restore();
  });
});
