// @vitest-environment happy-dom
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { hudEditor, renderIn } from "../test-editor";
import { click, flush, key, settle, type } from "../test-utils";
import { App } from "./App";
import { createEditor } from "./create-editor";
import { sampleFiles } from "./sample";
import { render } from "../test-utils";
import { EditorProvider } from "./context";

function stubCanvas(): () => void {
  const ctx = { fillStyle: "", globalAlpha: 1, fillRect: () => undefined, clearRect: () => undefined };
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  return () => void (HTMLCanvasElement.prototype.getContext = orig);
}
const noMount = { mount: async () => ({ ok: false as const, diagnostics: [] }) };
const opts = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };

describe("App", () => {
  it("has the landmarks of the mockup: title bar, toolbar, project, scene, inspector and status bar", async () => {
    const restore = stubCanvas();
    const { editor } = hudEditor();
    const r = renderIn(editor, <App editor={editor} stageDeps={noMount} />);
    const q = (s: string) => r.container.querySelector(s);
    expect(q("header.titlebar")).not.toBeNull();
    expect(q('.toolbar [aria-label="Tools"]')).not.toBeNull();
    expect(q('aside[aria-label="Project"]')).not.toBeNull();
    expect(q('section[aria-label="Scene"]')).not.toBeNull();
    expect(q('aside[aria-label="Inspector"]')).not.toBeNull();
    expect(q("footer.status")).not.toBeNull();
    expect([...r.container.querySelectorAll('[role="tree"]')].map((t) => t.getAttribute("aria-label"))).toEqual(["Scene hierarchy"]);
    expect([...r.container.querySelectorAll('[aria-label="Mode"] button')].map((b) => b.textContent)).toEqual(["Design", "Animate"]);
    expect(r.container.querySelector(".toolbar")!.textContent).toContain("Export");
    for (const word of ["profile", "avatar", "invite", "assistant", "chat"]) expect(r.container.textContent!.toLowerCase()).not.toContain(word);
    await settle();
    r.unmount();
    restore();
  });

  it("has no axe violations at start, with a selection, in every mode, and with menus and dialogs open", async () => {
    const restore = stubCanvas();
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <App editor={editor} stageDeps={noMount} />);
    const check = async (what: string) => {
      const v = (await axe.run(r.container, opts)).violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.html.slice(0, 110)).join(" | ")}`);
      expect(v, what).toEqual([]);
    };
    await check("start");
    flush(() => project.selection.set([{ kind: "node", owner: "Hud", id: "hp_fill" }]));
    await check("selection");
    for (const m of ["animate", "code", "design"] as const) {
      flush(() => editor.setMode(m));
      await check(m);
    }
    click([...r.container.querySelectorAll("button")].find((b) => b.textContent === "+ Add component")!);
    await check("add component menu");
    key(document.activeElement!, "Escape");
    click([...r.container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "File")!);
    await check("file menu");
    key(document.activeElement!, "Escape");
    flush(() => editor.ask({ title: "Rename node", label: "Id", initial: "x", onSubmit: () => undefined }));
    await check("prompt dialog");
    await settle();
    r.unmount();
    restore();
  }, 60_000);

  it("works by keyboard alone: pick a node in the tree, edit a field in the inspector, undo, and change mode", async () => {
    const restore = stubCanvas();
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <App editor={editor} stageDeps={noMount} />);
    const tree = r.container.querySelector('[role="tree"]')!;
    const row = (id: string) => tree.querySelector(`[data-tree-id="${id}"]`) as HTMLElement;
    row("ghost").focus();
    key(row("ghost"), "ArrowUp");
    key(document.activeElement!, "ArrowDown");
    expect(project.selection.items.value).toEqual([{ kind: "node", owner: "Hud", id: "ghost" }]);
    const speed = r.container.querySelector('[data-component="PlayerController"] [aria-label="speed"]') as HTMLInputElement;
    type(speed, "99");
    key(speed, "Enter");
    expect(project.activeDoc.value!.text().includes("PlayerController { speed: 99 }")).toBe(true);
    speed.blur();
    key(document.body, "z", { ctrlKey: true });
    expect(project.activeDoc.value!.dirty.value).toBe(false);
    key(document.body, "3", { altKey: true });
    expect(editor.layout.mode.value).toBe("code");
    key(document.body, "1", { altKey: true });
    expect(editor.layout.mode.value).toBe("design");
    expect(project.selection.items.value).toHaveLength(1);
    await settle();
    r.unmount();
    restore();
  });
});

describe("createEditor", () => {
  it("opens the sample project: the button as the active document, and the reference HUD with its scripts", () => {
    const files = sampleFiles();
    expect([...files.keys()].sort()).toEqual(["button.grd", "hud.grd", "scripts/DamageTrail.ts", "scripts/Damager.ts", "scripts/Pickup.ts", "scripts/PlayerController.ts", "scripts/Spawner.ts"]);
    const editor = createEditor(window as never);
    const p = editor.project.value;
    expect(p.name.value).toBe("home");
    expect(p.activeDoc.value!.path).toBe("button.grd");
    expect(p.activeOwner.value).toBe("Home");
    expect(p.activeDoc.value!.problems.value.filter((d) => d.severity === "error")).toEqual([]);
    expect(p.registry.value.has("Spawner")).toBe(true);
    expect(editor.play.state.value).toBe("stopped");
    expect(editor.layout.mode.value).toBe("design");
    const r = render(<EditorProvider editor={editor}><div /></EditorProvider>);
    r.unmount();
    editor.dispose();
  });
});
