// @vitest-environment happy-dom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { newNode } from "../model/ops";
import { findNode, findOwner, rootsOf, walk } from "../model/tree";
import { hudEditor, renderIn } from "../test-editor";
import { click, flush, key, settle, type } from "../test-utils";
import { DataPanel } from "./DataPanel";
import { HierarchyPanel } from "./HierarchyPanel";
import { LeftPanel } from "./LeftPanel";
import { ROOT_ID } from "./hierarchy-model";

const rowIds = (c: HTMLElement): string[] => [...c.querySelectorAll('[role="treeitem"]')].map((r) => (r as HTMLElement).dataset.treeId!);
const row = (c: HTMLElement, id: string): HTMLElement => c.querySelector(`[data-tree-id="${id}"]`) as HTMLElement;
const sel = (project: ReturnType<typeof hudEditor>["project"]): string[] => project.selection.items.value.map((i) => (i.kind === "node" ? i.id : i.name));

describe("HierarchyPanel", () => {
  it("is an ARIA tree of the artboard's nodes with type icons, component counts, bound and 9s tags", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <HierarchyPanel />);
    const tree = r.container.querySelector('[role="tree"]')!;
    expect(tree.getAttribute("aria-label")).toBe("Scene hierarchy");
    expect(tree.getAttribute("aria-multiselectable")).toBe("true");
    const ids = rowIds(r.container);
    expect(ids[0]).toBe(ROOT_ID);
    expect(ids).toContain("hp_fill");
    expect(row(r.container, "hp_fill").getAttribute("aria-level")).toBe("3");
    const text = (id: string) => row(r.container, id).textContent!;
    expect(text("hp_bar")).toContain("9s");
    expect(text("hp_fill")).toContain("$");
    expect(text("hp_fill")).toContain("x1");
    expect(text("hp_bar")).toContain("x1");
    expect(text("ghost")).toContain("2f");
    expect(row(r.container, "ghost").getAttribute("aria-label")).toBe("sprite, ghost, 4 components");
    expect(r.container.querySelectorAll('[tabindex="0"]').length).toBeGreaterThanOrEqual(1);
    expect(r.container.querySelector(".sec-h")!.textContent).toContain("12 nodes");
    r.unmount();
  });

  it("click, Ctrl+click and Shift+click select; arrows move focus and selection", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <HierarchyPanel />);
    click(row(r.container, "floor"));
    expect(sel(project)).toEqual(["floor"]);
    click(row(r.container, "ghost"), { ctrlKey: true });
    expect(sel(project)).toEqual(["floor", "ghost"]);
    click(row(r.container, "moon"));
    click(row(r.container, "ghost"), { shiftKey: true });
    expect(sel(project)).toEqual(["moon", "entities", "ghost"]);
    key(row(r.container, "ghost"), "ArrowDown");
    expect(sel(project)).toEqual(["dialog"]);
    expect(document.activeElement).toBe(row(r.container, "dialog"));
    key(row(r.container, "dialog"), "Home");
    expect(project.selection.items.value).toEqual([]);
    expect(document.activeElement).toBe(row(r.container, ROOT_ID));
    r.unmount();
  });

  it("Left collapses a parent, Right expands it, and hidden children leave the tree", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <HierarchyPanel />);
    click(row(r.container, "dialog"));
    expect(rowIds(r.container)).toContain("message");
    key(row(r.container, "dialog"), "ArrowLeft");
    expect(row(r.container, "dialog").getAttribute("aria-expanded")).toBe("false");
    expect(rowIds(r.container)).not.toContain("message");
    key(row(r.container, "dialog"), "ArrowRight");
    expect(rowIds(r.container)).toContain("message");
    r.unmount();
  });

  it("Alt+Down reorders, Alt+Right reparents, and both undo", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <HierarchyPanel />);
    const doc = project.activeDoc.value!;
    const before = rootsOf(findOwner(doc.file.value, "Hud")!).map((n) => n.id);
    click(row(r.container, before[1]!));
    key(row(r.container, before[1]!), "ArrowDown", { altKey: true });
    expect(rootsOf(findOwner(doc.file.value, "Hud")!).map((n) => n.id).slice(1, 3)).toEqual([before[2], before[1]]);
    expect(rowIds(r.container).indexOf(before[2]!)).toBeLessThan(rowIds(r.container).indexOf(before[1]!));
    flush(() => editor.undo());
    expect(rootsOf(findOwner(doc.file.value, "Hud")!).map((n) => n.id)).toEqual(before);
    key(row(r.container, before[1]!), "ArrowRight", { altKey: true });
    expect(findNode(doc.file.value, { owner: "Hud", id: before[0]! })!.children.map((c) => c.id)).toContain(before[1]);
    r.unmount();
  });

  it("Delete removes the selection, Ctrl+D duplicates, F2 asks for a new id", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <HierarchyPanel />);
    const doc = project.activeDoc.value!;
    click(row(r.container, "ghost"));
    key(row(r.container, "ghost"), "d", { ctrlKey: true });
    expect(findNode(doc.file.value, { owner: "Hud", id: "ghost_2" })).not.toBeNull();
    expect(sel(project)).toEqual(["ghost_2"]);
    key(row(r.container, "ghost_2"), "F2");
    expect(editor.prompt.value!.title).toBe("Rename node");
    expect(editor.prompt.value!.validate!("Bad Name")).toMatch(/snake_case/);
    expect(editor.prompt.value!.validate!("ghost")).toMatch(/already used/);
    flush(() => editor.prompt.value!.onSubmit("boo"));
    expect(findNode(doc.file.value, { owner: "Hud", id: "boo" })).not.toBeNull();
    expect(sel(project)).toEqual(["boo"]);
    key(row(r.container, "boo"), "Delete");
    expect(findNode(doc.file.value, { owner: "Hud", id: "boo" })).toBeNull();
    expect(project.selection.items.value).toEqual([]);
    flush(() => editor.undo());
    flush(() => editor.undo());
    flush(() => editor.undo());
    expect(doc.dirty.value).toBe(false);
    r.unmount();
  });

  it("the context menu (menu key) adds nodes, adds components and creates prefabs", async () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <HierarchyPanel />);
    const doc = project.activeDoc.value!;
    click(row(r.container, "entities"));
    key(row(r.container, "entities"), "ContextMenu");
    const menu = () => document.body.querySelector('[role=\"menu\"]') as HTMLElement;
    expect(menu().getAttribute("aria-label")).toBe("Node actions");
    const item = (label: string) => [...menu().querySelectorAll('[role="menuitem"]')].find((i) => i.textContent!.startsWith(label)) as HTMLElement;
    click(item("rect"));
    expect(findNode(doc.file.value, { owner: "Hud", id: "entities" })!.children.map((c) => c.id)).toEqual(["rect"]);
    expect(sel(project)).toEqual(["rect"]);
    key(row(r.container, "rect"), "ContextMenu");
    click(item("Add component"));
    expect(menu().getAttribute("aria-label")).toBe("Add component");
    click(item("HitFlash"));
    expect(findNode(doc.file.value, { owner: "Hud", id: "rect" })!.components.map((c) => c.type)).toEqual(["HitFlash"]);
    click(row(r.container, "ghost"));
    key(row(r.container, "ghost"), "ContextMenu");
    click(item("Create prefab"));
    expect(doc.file.value.decls.some((d) => d.kind === "prefab" && d.name === "Ghost")).toBe(true);
    key(document.body, "Escape");
    await settle();
    r.unmount();
  });

  it("dropping a row onto another reparents it, and the drag is undoable", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <HierarchyPanel />);
    const doc = project.activeDoc.value!;
    const dt = { effectAllowed: "", dropEffect: "", data: "" as string, setData(_t: string, d: string) { this.data = d; } };
    const fire = (el: HTMLElement, type: string) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, "dataTransfer", { value: dt });
      Object.defineProperty(e, "clientY", { value: 0 });
      flush(() => void el.dispatchEvent(e));
      return e;
    };
    expect(row(r.container, "ghost").getAttribute("draggable")).toBe("true");
    expect(row(r.container, ROOT_ID).getAttribute("draggable")).toBeNull();
    fire(row(r.container, "ghost"), "dragstart");
    const over = fire(row(r.container, "entities"), "dragover");
    expect(over.defaultPrevented).toBe(true);
    expect(row(r.container, "entities").className).toContain("drop-into");
    fire(row(r.container, "entities"), "drop");
    expect(findNode(doc.file.value, { owner: "Hud", id: "entities" })!.children.map((c) => c.id)).toEqual(["ghost"]);
    flush(() => editor.undo());
    expect(doc.dirty.value).toBe(false);
    r.unmount();
  });

  it("virtualizes more than 200 rows", () => {
    const { editor, project } = hudEditor();
    const doc = project.activeDoc.value!;
    const ops = Array.from({ length: 600 }, (_, i) => ({ t: "insertNode" as const, owner: "Hud", parent: null, index: 99 + i, node: newNode("rect", `tile_${i}`) }));
    expect(doc.run("Add many", ops)).toBe(true);
    const r = renderIn(editor, <HierarchyPanel />);
    const rendered = rowIds(r.container).length;
    expect(rendered).toBeGreaterThan(5);
    expect(rendered).toBeLessThan(80);
    expect(r.container.querySelector(".sec-h")!.textContent).toContain("612 nodes");
    expect(r.container.querySelector('[role="treeitem"]')!.getAttribute("aria-setsize")).toBe("1");
    let count = 0;
    walk(rootsOf(findOwner(doc.file.value, "Hud")!), () => count++);
    expect(count).toBe(612);
    r.unmount();
  });

  it("shows the prefab's nodes when a prefab is chosen as the scope", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <HierarchyPanel />);
    flush(() => (project.scope.value = "Gem"));
    expect(row(r.container, ROOT_ID).textContent).toContain("Gem");
    expect(row(r.container, ROOT_ID).getAttribute("aria-label")).toBe("Gem, prefab");
    click(row(r.container, ROOT_ID));
    expect(project.selection.items.value).toEqual([{ kind: "prefab", name: "Gem" }]);
    r.unmount();
  });
});

describe("DataPanel", () => {
  const field = (c: HTMLElement, label: string) => c.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;

  it("lists every property with its type name and a control that fits the type", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <DataPanel />);
    const rows = [...r.container.querySelectorAll(".vm-row")];
    expect(rows.map((x) => (x as HTMLElement).dataset.prop)).toEqual(["name", "hp", "trail", "score", "isHurt"]);
    expect(rows[0]!.querySelector(".type")!.textContent).toBe("text");
    expect(rows[1]!.querySelector(".type")!.className).toContain("t-number");
    expect(field(r.container, "name").value).toBe("BOO!");
    expect(field(r.container, "hp slider").type).toBe("range");
    expect(field(r.container, "hp slider").max).toBe("100");
    expect(field(r.container, "hp").getAttribute("role")).toBe("spinbutton");
    expect(field(r.container, "hp").value).toBe("72");
    expect(field(r.container, "score").value).toBe("120");
    const fire = field(r.container, "Fire isHurt") as unknown as HTMLButtonElement;
    expect(fire.disabled).toBe(true);
    r.unmount();
  });

  it("editing while stopped changes the stored value, as one undoable step per edit", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <DataPanel />);
    const doc = project.activeDoc.value!;
    const hp = () => doc.file.value.decls.flatMap((d) => (d.kind === "viewmodel" ? d.props : [])).find((p) => p.name === "hp")!.default;
    const input = field(r.container, "hp");
    type(input, "250");
    key(input, "Enter");
    expect(hp()).toEqual({ t: "num", v: 100 });
    type(input, "abc");
    key(input, "Enter");
    expect(hp()).toEqual({ t: "num", v: 100 });
    expect(input.value).toBe("100");
    key(input, "ArrowDown", { shiftKey: true });
    expect(hp()).toEqual({ t: "num", v: 90 });
    flush(() => editor.undo());
    flush(() => editor.undo());
    expect(hp()).toEqual({ t: "num", v: 72 });
    expect(doc.dirty.value).toBe(false);
    type(field(r.container, "name"), "HEY");
    expect(r.container.querySelector<HTMLInputElement>('[aria-label="name"]')!.value).toBe("HEY");
    r.unmount();
  });

  it("while playing, edits go to the running scene and values from the scene show up", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <DataPanel />);
    const sender = { setData: vi.fn(), fire: vi.fn() };
    flush(() => editor.live.attach(sender));
    const doc = project.activeDoc.value!;
    const input = field(r.container, "hp");
    type(input, "40");
    key(input, "Enter");
    expect(sender.setData).toHaveBeenCalledWith("Player.hp", 40);
    expect(doc.dirty.value).toBe(false);
    flush(() => editor.live.receive([["Player.hp", 12], ["Player.name", "OUCH"]]));
    expect(field(r.container, "hp").value).toBe("12");
    expect(field(r.container, "name").value).toBe("OUCH");
    const fire = field(r.container, "Fire isHurt") as unknown as HTMLButtonElement;
    expect(fire.disabled).toBe(false);
    click(fire);
    expect(sender.fire).toHaveBeenCalledWith("Player.isHurt");
    flush(() => editor.live.detach());
    expect(field(r.container, "hp").value).toBe("72");
    r.unmount();
  });

  it("adds a property, renames one in every reference, and confirms before deleting a used one", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <DataPanel />);
    const doc = project.activeDoc.value!;
    click([...r.container.querySelectorAll("button")].find((b) => b.textContent === "+ Prop")!);
    click([...document.body.querySelectorAll('[role=\"menuitem\"]')].find((i) => i.textContent === "bool")!);
    expect([...r.container.querySelectorAll(".vm-row")].map((x) => (x as HTMLElement).dataset.prop)).toContain("value");
    expect(field(r.container, "value").type).toBe("checkbox");

    const actions = (prop: string) => r.container.querySelector(`[data-prop="${prop}"] [aria-haspopup="menu"]`) as HTMLElement;
    click(actions("hp"));
    click([...document.body.querySelectorAll('[role=\"menuitem\"]')].find((i) => i.textContent === "Rename…")!);
    expect(editor.prompt.value!.validate!("score")).toMatch(/already a property/);
    flush(() => editor.prompt.value!.onSubmit("health"));
    expect(r.container.querySelector('[data-prop="health"]')).not.toBeNull();
    expect(doc.text().includes("when Player.health < 25")).toBe(true);

    click(actions("health"));
    click([...document.body.querySelectorAll('[role=\"menuitem\"]')].find((i) => i.textContent === "Delete")!);
    expect(editor.confirmation.value!.message).toContain("Player.health is used in 3 places");
    click(actions("value"));
    click([...document.body.querySelectorAll('[role=\"menuitem\"]')].find((i) => i.textContent === "Delete")!);
    expect(editor.confirmation.value!.message).toContain("Player.health");
    expect(r.container.querySelector('[data-prop="value"]')).toBeNull();
    r.unmount();
  });
});

describe("LeftPanel", () => {
  it("shows the five sections with their lists", () => {
    const { editor } = hudEditor();
    const r = renderIn(editor, <LeftPanel />);
    // An icon rail chooses the one section shown (a vertical tablist).
    const rail = [...r.container.querySelectorAll<HTMLButtonElement>('.rail [role="tab"]')];
    expect(rail.map((b) => b.getAttribute("aria-label"))).toEqual(["Hierarchy", "Assets", "Scripts", "Animations", "Data"]);
    expect(rail[0]!.getAttribute("aria-selected")).toBe("true");
    const shown = () => r.container.querySelector("#side-panel")!.textContent!;
    const open = (label: string) => click(rail.find((b) => b.getAttribute("aria-label") === label)!);
    expect(r.container.querySelector(".sec-h")!.textContent).toContain("Hierarchy");
    open("Scripts");
    expect(shown()).toContain("PlayerController");
    expect(shown()).toContain("used 1x");
    open("Animations");
    expect(shown()).toContain("idle_float");
    expect(shown()).toContain("Hud_Logic");
    open("Assets");
    expect(shown()).toContain("sweetie");
    key(rail[3]!, "ArrowDown");
    expect(editor.sideView.value).toBe("data");
    r.unmount();
  });

  it("choosing a prefab in Assets edits it", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <LeftPanel />);
    flush(() => (editor.sideView.value = "assets"));
    const gem = () => [...r.container.querySelectorAll("button")].find((b) => b.title.startsWith("Edit prefab Gem"))!;
    // A click previews the prefab in a tab (italic), a double click keeps it.
    click(gem());
    expect(project.activeOwner.value).toBe("Gem");
    expect(project.selection.items.value).toEqual([{ kind: "prefab", name: "Gem" }]);
    expect(editor.tabs.current()).toMatchObject({ kind: "prefab", name: "Gem", preview: true });
    act(() => {
      gem().dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(editor.tabs.current()!.preview).toBe(false);
    flush(() => editor.closeTab(editor.tabs.current()!.id));
    expect(project.activeOwner.value).toBe("Hud");
    r.unmount();
  });
});
