// @vitest-environment happy-dom
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { Editor } from "../app/editor";
import { EditorProvider } from "../app/context";
import { NEW_PROJECT_TEXT, Session } from "../io/session";
import { fakeEnv } from "../io/test-fs";
import { Project } from "../model/project";
import { HUD_TEXT } from "../model/test-ops";
import { click, flush, key, keyUp, render } from "../test-utils";
import { DEFAULT_LAYOUT, LIMITS, Layout, layoutKey, parseLayout, safeStore, type KeyValueStore } from "./layout";
import { Shell } from "./Shell";

class MemStore implements KeyValueStore {
  readonly map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
}

function makeEditor(store: KeyValueStore = new MemStore()) {
  const env = fakeEnv();
  const project = Project.fromFiles("hud", new Map([["hud.grd", HUD_TEXT], ["menu.grd", NEW_PROJECT_TEXT]]));
  const session = new Session(project, env);
  const editor = new Editor(session, store);
  return { editor, session, env, store, project };
}

const regions = (
  <Shell
    left={<aside aria-label="Project" data-testid="left"><div data-testid="left-scroll" /></aside>}
    center={<section className="center" aria-label="Scene" />}
    inspector={<aside aria-label="Inspector" />}
    status={<div className="status" />}
  />
);

describe("parseLayout", () => {
  it("any input gives a layout whose sizes are inside their limits", () => {
    fc.assert(
      fc.property(fc.anything(), (v) => {
        const s = parseLayout(v);
        for (const k of ["left", "right", "dock"] as const) {
          expect(s[k]).toBeGreaterThanOrEqual(LIMITS[k].min);
          expect(s[k]).toBeLessThanOrEqual(LIMITS[k].max);
          expect(Number.isInteger(s[k])).toBe(true);
        }
        expect(["design", "animate", "code"]).toContain(s.mode);
      }),
    );
    fc.assert(fc.property(fc.string(), (s) => void parseLayout(s)));
  });
  it("reads saved text, falls back per field, and ignores garbage", () => {
    expect(parseLayout('{"left":300,"mode":"code"}')).toEqual({ ...DEFAULT_LAYOUT, left: 300, mode: "code" });
    expect(parseLayout('{"left":9999,"right":"wide","mode":"zen"}')).toEqual({ ...DEFAULT_LAYOUT, left: LIMITS.left.max });
    expect(parseLayout("not json")).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
  });
  it("safeStore survives a localStorage that throws", () => {
    const hostile = { setItem: () => { throw new Error("denied"); }, getItem: () => { throw new Error("denied"); } };
    const s = safeStore({ localStorage: hostile });
    s.setItem("a", "1");
    expect(s.getItem("a")).toBe("1");
  });
});

describe("Layout", () => {
  it("saves sizes and mode per project and loads them back", () => {
    const store = new MemStore();
    const a = new Layout(store, "hud");
    a.left.value = 300;
    a.mode.value = "animate";
    expect(JSON.parse(store.map.get(layoutKey("hud"))!)).toMatchObject({ left: 300, mode: "animate" });
    const b = new Layout(store, "hud");
    expect(b.state).toMatchObject({ left: 300, mode: "animate" });
    const other = new Layout(store, "menu");
    expect(other.state).toEqual(DEFAULT_LAYOUT);
    b.load("menu");
    expect(b.left.value).toBe(DEFAULT_LAYOUT.left);
    expect(JSON.parse(store.map.get(layoutKey("hud"))!).left).toBe(300);
    a.dispose();
    b.dispose();
    other.dispose();
  });
});

describe("Shell", () => {
  it("lays out the title bar, toolbar, panels and status bar, with no account or agent UI", () => {
    const { editor } = makeEditor();
    const r = render(<EditorProvider editor={editor}>{regions}</EditorProvider>);
    const text = r.container.textContent!.toLowerCase();
    expect(r.container.querySelector("header.titlebar")).not.toBeNull();
    expect(r.container.querySelector(".toolbar")).not.toBeNull();
    expect(r.container.querySelectorAll('[role="separator"]')).toHaveLength(2);
    expect(r.container.querySelector(".status")).not.toBeNull();
    for (const word of ["profile", "avatar", "invite", "sign in", "account", "assistant", "chat"]) expect(text).not.toContain(word);
    // The document tabs live above the center column, not in the title bar; the title bar has the stage's view controls.
    expect(r.container.querySelector('header.titlebar [role="tab"]')).toBeNull();
    expect(r.container.querySelector('header.titlebar [aria-label="Stage view"]')).not.toBeNull();
    expect(r.container.querySelector('[data-testid="saved-state"]')!.textContent).toContain("saved");
    r.unmount();
    editor.dispose();
  });

  it("switching modes keeps the selection and keeps the panels mounted (so scroll positions survive)", () => {
    const { editor, project } = makeEditor();
    const r = render(<EditorProvider editor={editor}>{regions}</EditorProvider>);
    flush(() => project.selection.set([{ kind: "node", owner: "Hud", id: "ghost" }]));
    const scroller = r.container.querySelector('[data-testid="left-scroll"]') as HTMLElement;
    scroller.scrollTop = 120;
    const modeButtons = () => [...r.container.querySelectorAll('[aria-label="Mode"] button')] as HTMLElement[];
    click(modeButtons()[1]!);
    expect(editor.layout.mode.value).toBe("animate");
    expect(modeButtons()[1]!.getAttribute("aria-pressed")).toBe("true");
    click(modeButtons()[0]!);
    expect(modeButtons()[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(project.selection.items.value).toEqual([{ kind: "node", owner: "Hud", id: "ghost" }]);
    expect(r.container.querySelector('[data-testid="left-scroll"]')).toBe(scroller);
    expect(scroller.scrollTop).toBe(120);
    r.unmount();
    editor.dispose();
  });

  it("splitters resize with the keyboard, are named, and persist for the project", () => {
    const { editor, store } = makeEditor();
    const r = render(<EditorProvider editor={editor}>{regions}</EditorProvider>);
    const [left, right] = [...r.container.querySelectorAll('[role="separator"]')] as HTMLElement[];
    expect(left!.getAttribute("aria-label")).toBe("Resize left panel");
    expect(left!.getAttribute("aria-valuenow")).toBe("264");
    key(left!, "ArrowRight");
    expect(editor.layout.left.value).toBe(272);
    expect((r.container.querySelector(".app") as HTMLElement).style.getPropertyValue("--left")).toBe("272px");
    key(right!, "ArrowLeft");
    expect(editor.layout.right.value).toBe(328);
    expect(JSON.parse((store as MemStore).map.get(layoutKey("hud"))!)).toMatchObject({ left: 272, right: 328 });
    key(left!, "Home");
    expect(editor.layout.left.value).toBe(LIMITS.left.min);
    r.unmount();
    editor.dispose();
  });

  it("Ctrl+Z, Ctrl+S, Alt+3 and Space are wired; Space inside a text field is left alone", () => {
    const { editor } = makeEditor();
    const r = render(
      <EditorProvider editor={editor}>
        <Shell left={<input aria-label="name" />} center={<div />} inspector={<div />} status={<div />} />
      </EditorProvider>,
    );
    const start = vi.spyOn(editor.play, "start").mockResolvedValue(false);
    flush(() => void editor.doc.value!.run("Move", [{ t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 5, y: 5 } }]));
    const save = vi.spyOn(editor.session, "save");
    key(document.body, "z", { ctrlKey: true });
    expect(editor.doc.value!.dirty.value).toBe(false);
    key(document.body, "y", { ctrlKey: true });
    expect(editor.doc.value!.dirty.value).toBe(true);
    key(document.body, "3", { altKey: true });
    expect(editor.layout.mode.value).toBe("code");
    key(document.body, " ");
    expect(start).not.toHaveBeenCalled();
    keyUp(document.body, " ");
    expect(start).toHaveBeenCalledTimes(1);
    const input = r.container.querySelector("input")!;
    key(input, " ");
    keyUp(input, " ");
    key(input, "z", { ctrlKey: true });
    expect(start).toHaveBeenCalledTimes(1);
    expect(editor.doc.value!.dirty.value).toBe(true);
    key(document.body, "s", { ctrlKey: true });
    expect(save).toHaveBeenCalledTimes(1);
    r.unmount();
    editor.dispose();
  });

  it("document tabs switch the active document", () => {
    const { editor, project } = makeEditor();
    const first = editor.tabs.current()!;
    expect(first.doc).toBe("hud.grd");
    flush(() => editor.openTab({ kind: "source", doc: "menu.grd", name: "menu.grd" }));
    expect(project.activePath.value).toBe("menu.grd");
    expect(editor.view.value).toBe("code");
    flush(() => editor.tabs.activate(first.id));
    expect(project.activePath.value).toBe("hud.grd");
    expect(editor.view.value).toBe("stage");
    editor.dispose();
  });

  it("the layout of the next project loads when a project is opened", () => {
    const { editor, session, store } = makeEditor();
    (store as MemStore).setItem(layoutKey("menu"), JSON.stringify({ left: 400, right: 300, dock: 200, mode: "code" }));
    session.project.value = Project.fromFiles("menu", new Map([["main.grd", NEW_PROJECT_TEXT]]));
    // The sizes come from the saved layout; the mode follows the active tab (the project's first artboard: a stage mode).
    expect(editor.layout.state).toEqual({ left: 400, right: 300, dock: 200, mode: "design" });
    editor.dispose();
  });
});
