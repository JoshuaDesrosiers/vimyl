// @vitest-environment happy-dom
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { App } from "../app/App";
import { shortcutFor } from "../app/shortcuts";
import { hudEditor, renderIn } from "../test-editor";
import { click, flush, key, settle } from "../test-utils";

function stubCanvas(): () => void {
  const ctx = { fillStyle: "", globalAlpha: 1, fillRect: () => undefined, clearRect: () => undefined };
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  return () => void (HTMLCanvasElement.prototype.getContext = orig);
}


const noMount = { mount: async () => ({ ok: false as const, diagnostics: [] }) };
const base = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };

describe("paint shortcuts (R1.1, R4.1)", () => {
  it("letters choose tools and digits choose colors, but never inside a field or a tree", () => {
    const tool = (k: string, target?: Partial<{ tagName: string; getAttribute(n: string): string | null; type: string }>) => shortcutFor({ key: k, ...base, ...(target !== undefined ? { target: target as EventTarget } : {}) });
    expect(["v", "b", "e", "g", "i", "l", "r", "m"].map((k) => tool(k))).toEqual(["toolSelect", "toolPencil", "toolEraser", "toolFill", "toolPicker", "toolLine", "toolRect", "toolMarquee"]);
    expect(tool("B")).toBe("toolPencil");
    expect(["0", "1", "5", "9"].map((k) => tool(k))).toEqual(["color0", "color1", "color5", "color9"]);
    // A text field keeps its letters; so does a tree (type-to-select), a menu and a slider.
    expect(tool("b", { tagName: "INPUT", type: "text" })).toBeNull();
    expect(tool("b", { tagName: "TEXTAREA" })).toBeNull();
    for (const role of ["treeitem", "menuitem", "slider", "option", "tab"]) expect(tool("r", { tagName: "DIV", getAttribute: (n) => (n === "role" ? role : null) })).toBeNull();
    // Shift, Ctrl and Alt are other shortcuts (or none).
    expect(shortcutFor({ key: "B", ...base, shiftKey: true })).toBeNull();
    expect(shortcutFor({ key: "b", ...base, ctrlKey: true })).toBeNull();
    expect(shortcutFor({ key: "1", ...base, altKey: true })).toBe("modeDesign");
  });
});

describe("the toolbar and the whole app with a paint tool (R4, quality bar)", () => {
  it("the toolbar names every paint tool, shows which is active, and the tools toggle", async () => {
    const restore = stubCanvas();
    const { editor } = hudEditor();
    const r = renderIn(editor, <App editor={editor} stageDeps={noMount} />);
    const names = () => [...r.container.querySelectorAll<HTMLButtonElement>('.toolbar [role="group"][aria-label="Tools"] button')].map((b) => b.getAttribute("aria-label"));
    // On an artboard tab there is nothing to paint: the paint tools are not in the toolbar, and their keys do nothing.
    expect(names()).not.toContain("Pencil tool");
    key(document.body, "b");
    expect(editor.tool.value).toBe("select");
    flush(() => editor.openTab({ kind: "sprite", doc: editor.doc.value!.path, name: "ghost" }));
    await settle();
    expect(names()).toEqual(expect.arrayContaining(["Select tool", "Pencil tool", "Eraser tool", "Fill tool", "Picker tool", "Line tool", "Rectangle tool", "Select pixels tool", "Mirror X", "Mirror Y", "Filled rectangles"]));
    const pencil = r.container.querySelector<HTMLButtonElement>("button[aria-label='Pencil tool']")!;
    expect(editor.tool.value).toBe("pencil");
    expect(pencil.getAttribute("aria-pressed")).toBe("true");
    expect(r.container.querySelector("button[aria-label='Select tool']")!.getAttribute("aria-pressed")).toBe("false");
    click(r.container.querySelector("button[aria-label='Mirror X']")!);
    expect(editor.paint.mirrorX.value).toBe(true);
    expect(r.container.querySelector("button[aria-label='Mirror X']")!.getAttribute("aria-pressed")).toBe("true");
    // The status bar says what the tool does.
    expect(r.container.querySelector("footer.status")!.textContent).toContain("B pencil: paints the source asset in place");
    // The keyboard does the same from anywhere that is not a field.
    key(document.body, "e");
    expect(editor.tool.value).toBe("eraser");
    key(document.body, "v");
    expect(editor.tool.value).toBe("select");
    await settle();
    r.unmount();
    restore();
  });

  it("has no axe violations in a drawing tab and with the palette editor open", async () => {
    const restore = stubCanvas();
    const { editor } = hudEditor();
    const r = renderIn(editor, <App editor={editor} stageDeps={noMount} />);
    flush(() => editor.openTab({ kind: "sprite", doc: editor.doc.value!.path, name: "ghost" }));
    await settle();
    const opts = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };
    const run = async (what: string) => {
      const v = (await axe.run(document.body, opts)).violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`);
      expect(v, what).toEqual([]);
    };
    await run("pencil tool with the palette");
    click([...r.container.querySelectorAll<HTMLButtonElement>(".ctx-row button")].find((b) => b.textContent === "Edit")!);
    await run("palette editor");
    key(document.activeElement!, "Escape");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await settle();
    r.unmount();
    restore();
  }, 60_000);
});
