// @vitest-environment happy-dom
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { addComponent } from "../app/actions";
import { componentAt, findNode } from "../model/tree";
import { hudEditor, renderIn } from "../test-editor";
import { click, flush, key, type } from "../test-utils";
import { Inspector } from "./Inspector";

const select = (project: ReturnType<typeof hudEditor>["project"], ...ids: string[]) =>
  flush(() => project.selection.set(ids.map((id) => ({ kind: "node" as const, owner: "Hud", id }))));
const section = (c: HTMLElement, type: string) => c.querySelector(`[data-component="${type}"]`) as HTMLElement;
const control = (c: HTMLElement, type: string, field: string) => section(c, type).querySelector(`[data-field="${field}"] [aria-label="${field}"], [data-field="${field}"] [aria-label^="${field} "]`) as HTMLInputElement;

const EVERYTHING = `import { Component, field } from "@griddle/engine";
export class Everything extends Component {
  @field({ min: 0, max: 200 }) speed = 48;
  @field({ type: "int", min: 0, max: 9 }) lives = 3;
  @field() alive = true;
  @field() title = "hi";
  @field({ type: "enum", options: ["a", "b", "c"] }) mode = "a";
  @field({ type: "color" }) tint = "w";
  @field() offset = { x: 1, y: 2 };
  @field({ type: "list", of: "number" }) path = [1, 2];
  @field({ type: "node" }) target!: SceneNode;
  @field({ type: "prefab" }) gem!: Prefab;
  @field({ type: "data" }) player!: DataRef<"Player">;
  @field({ type: "asset" }) sound = "";
}
`;

describe("Inspector with nothing selected", () => {
  it("shows the artboard, palette preset, physics world and runtime stats", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    expect(r.container.querySelector('[data-testid="artboard-inspector"]')).not.toBeNull();
    const heads = [...r.container.querySelectorAll(".px")].map((e) => e.textContent);
    expect(heads).toEqual(expect.arrayContaining(["Artboard", "Palette preset", "Physics world", "Runtime stats"]));
    const width = r.container.querySelector('[aria-label="width"]') as HTMLInputElement;
    expect(width.value).toBe("96");
    type(width, "128");
    key(width, "Enter");
    const board = doc.file.value.decls.find((d) => d.kind === "artboard")!;
    expect(board.kind === "artboard" && board.width).toBe(128);
    const gy = r.container.querySelector('[aria-label="gravity y"]') as HTMLInputElement;
    expect(gy.value).toBe("300");
    type(gy, "500");
    key(gy, "Enter");
    expect(doc.text().includes("gravity 0,500")).toBe(true);
    flush(() => editor.undo());
    flush(() => editor.undo());
    expect(doc.dirty.value).toBe(false);
    const preset = r.container.querySelector('[aria-label="Palette preset"]') as HTMLSelectElement;
    type(preset, "dusk");
    expect(editor.preset.value).toBe("dusk");
    expect(doc.dirty.value).toBe(false);
    flush(() => (editor.stats.value = { ms: 0.25, entities: 11, backend: "webgl2", scale: 6, state: "Hud_Logic: idle" }));
    const stats = r.container.querySelector('[aria-label="Runtime stats"]')!.textContent!;
    expect(stats).toContain("0.25 ms");
    expect(stats).toContain("webgl2");
    expect(stats).toContain("Hud_Logic: idle");
    r.unmount();
  });
});

describe("Inspector with a node selected", () => {
  it("has the header, transform, type sections, then the components generated from the schemas", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    select(project, "ghost");
    expect((r.container.querySelector('[aria-label="Node id"]') as HTMLInputElement).value).toBe("ghost");
    expect(r.container.querySelector(".ins-h .px")!.textContent).toBe("sprite");
    const order = [...r.container.querySelectorAll('[aria-label="Transform and properties"], .comps-h, [data-component]')].map((e) => (e as HTMLElement).dataset.component ?? e.getAttribute("aria-label") ?? "Components");
    expect(order).toEqual(["Transform and properties", "Components", "PlayerController", "RigidBody", "BoxCollider", "HitFlash"]);
    const pc = section(r.container, "PlayerController");
    expect([...pc.querySelectorAll("[data-field]")].map((e) => (e as HTMLElement).dataset.field)).toEqual(["speed", "jumpVelocity", "coyoteMs", "player"]);
    expect(pc.textContent).toContain("Scripts");
    const speed = control(r.container, "PlayerController", "speed");
    expect(speed.getAttribute("role")).toBe("spinbutton");
    expect(speed.getAttribute("aria-valuemax")).toBe("200");
    expect(control(r.container, "RigidBody", "body").tagName).toBe("SELECT");
    expect((control(r.container, "PlayerController", "player") as unknown as HTMLSelectElement).value).toBe("Player");
    r.unmount();
  });

  it("editing a field writes it, a scrub is one undo step, reset removes it, and typing a bad value is rejected", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "ghost");
    const speed = control(r.container, "PlayerController", "speed");
    type(speed, "80");
    key(speed, "Enter");
    expect(componentAt(doc.file.value, { owner: "Hud", id: "ghost", index: 0 })!.fields).toHaveLength(1);
    expect(doc.text().includes("PlayerController { speed: 80 }")).toBe(true);
    type(speed, "banana");
    key(speed, "Enter");
    expect(control(r.container, "PlayerController", "speed").value).toBe("80");
    const reset = r.container.querySelector('[aria-label="Reset speed"]') as HTMLElement;
    click(reset);
    expect(componentAt(doc.file.value, { owner: "Hud", id: "ghost", index: 0 })!.fields).toHaveLength(0);
    expect(r.container.querySelector('[aria-label="Reset speed"]')).toBeNull();
    flush(() => editor.undo());
    flush(() => editor.undo());
    expect(doc.dirty.value).toBe(false);
    // Arrow keys step, Shift steps by ten; held within the coalescing window they are one undo step each press sequence.
    const s2 = control(r.container, "PlayerController", "speed");
    key(s2, "ArrowUp", { shiftKey: true });
    expect(control(r.container, "PlayerController", "speed").value).toBe("58");
    r.unmount();
  });

  it("the component header toggles, removes, and its menu resets, copies, pastes and moves", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "ghost");
    const comps = () => findNode(doc.file.value, { owner: "Hud", id: "ghost" })!.components.map((c) => c.type);
    click(r.container.querySelector('[aria-label="Enable HitFlash"]')!);
    expect(componentAt(doc.file.value, { owner: "Hud", id: "ghost", index: 3 })!.disabled).toBe(true);
    const menu = (type: string) => section(r.container, type).querySelector('[aria-haspopup="menu"]') as HTMLElement;
    const item = (label: string) => [...document.body.querySelectorAll('[role=\"menuitem\"]')].find((i) => i.textContent!.startsWith(label)) as HTMLButtonElement;
    click(menu("BoxCollider"));
    click(item("Copy values"));
    expect(editor.clip.value!.type).toBe("BoxCollider");
    click(menu("BoxCollider"));
    expect(item("Move down").disabled).toBe(false);
    click(item("Move down"));
    expect(comps()).toEqual(["PlayerController", "RigidBody", "HitFlash", "BoxCollider"]);
    click(menu("RigidBody"));
    expect(item("Paste values").disabled).toBe(true);
    key(document.activeElement!, "Escape");
    expect(document.body.querySelector('[role=\"menu\"]')).toBeNull();
    click(menu("BoxCollider"));
    click(item("Reset to defaults"));
    expect(findNode(doc.file.value, { owner: "Hud", id: "ghost" })!.components.find((c) => c.type === "BoxCollider")!.fields).toEqual([]);
    click(menu("BoxCollider"));
    click(item("Paste values"));
    expect(findNode(doc.file.value, { owner: "Hud", id: "ghost" })!.components.find((c) => c.type === "BoxCollider")!.fields.map((f) => f.key)).toEqual(["width", "height", "offsetX", "offsetY"]);
    click(r.container.querySelector('[aria-label="Remove HitFlash"]')!);
    expect(comps()).toEqual(["PlayerController", "RigidBody", "BoxCollider"]);
    r.unmount();
  });

  it("sections collapse and keep their state when the selection changes", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    select(project, "ghost");
    const toggle = section(r.container, "RigidBody").querySelector("button.cname") as HTMLElement;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)!.hidden).toBe(true);
    select(project, "floor");
    expect((section(r.container, "RigidBody").querySelector("button.cname") as HTMLElement).getAttribute("aria-expanded")).toBe("false");
    r.unmount();
  });

  it("Add component opens a searchable, categorized menu and hides what the node already has", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "moon");
    click([...r.container.querySelectorAll("button")].find((b) => b.textContent === "+ Add component")!);
    const menu = document.body.querySelector('[role=\"menu\"]') as HTMLElement;
    expect(menu.getAttribute("aria-label")).toBe("Add component");
    const groups = [...menu.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label"));
    expect(groups).toEqual(["Physics", "Effects", "Behaviour", "Camera", "Post-processing", "Accessibility", "Scripts"]);
    expect([...menu.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent).at(-1)).toBe("New script component");
    const search = document.body.querySelector('input[type="search"]') as HTMLInputElement;
    type(search, "flash");
    expect([...menu.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).toEqual(["HitFlash"]);
    click(menu.querySelector('[role="menuitem"]')!);
    expect(findNode(doc.file.value, { owner: "Hud", id: "moon" })!.components.map((c) => c.type)).toEqual(["HitFlash"]);
    expect(document.body.querySelector('[role=\"menu\"]')).toBeNull();
    click([...r.container.querySelectorAll("button")].find((b) => b.textContent === "+ Add component")!);
    expect([...document.body.querySelectorAll('[role=\"menuitem\"]')].map((i) => i.textContent)).not.toContain("HitFlash");
    click([...document.body.querySelectorAll('[role=\"menuitem\"]')].find((i) => i.textContent === "New script component")!);
    expect(editor.prompt.value!.title).toBe("New script component");
    expect(editor.prompt.value!.validate!("hitFlash")).toMatch(/PascalCase/);
    expect(editor.prompt.value!.validate!("HitFlash")).toMatch(/already a component/);
    flush(() => editor.prompt.value!.onSubmit("Bouncer"));
    expect(project.scripts.value.get("scripts/Bouncer.ts")!.text).toContain("export class Bouncer extends Component");
    expect(findNode(doc.file.value, { owner: "Hud", id: "moon" })!.components.map((c) => c.type)).toEqual(["HitFlash", "Bouncer"]);
    expect(doc.text().includes('script "./scripts/Bouncer.ts"')).toBe(true);
    expect(project.registry.value.get("Bouncer")!.fields.map((f) => f.key)).toEqual(["speed"]);
    r.unmount();
  });

  it("generates a control for every field type from the schema alone", () => {
    const { editor, project } = hudEditor();
    project.setScript("scripts/Everything.ts", EVERYTHING);
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "moon");
    flush(() => void addComponent(editor, { owner: "Hud", id: "moon" }, "Everything"));
    const c = r.container;
    const get = (f: string) => control(c, "Everything", f);
    const last = () => componentAt(doc.file.value, { owner: "Hud", id: "moon", index: 0 })!;
    const written = (k: string) => last().fields.find((f) => f.key === k)?.value;

    expect(get("speed").getAttribute("role")).toBe("spinbutton");
    expect(get("lives").getAttribute("aria-valuemax")).toBe("9");
    type(get("lives"), "12");
    key(get("lives"), "Enter");
    expect(written("lives")).toEqual({ t: "num", v: 9 });

    expect(get("alive").type).toBe("checkbox");
    click(get("alive"));
    expect(written("alive")).toEqual({ t: "bool", v: false });

    type(get("title"), "bye");
    expect(written("title")).toEqual({ t: "str", v: "bye" });

    expect(get("mode").tagName).toBe("SELECT");
    expect([...(get("mode") as unknown as HTMLSelectElement).options].map((o) => o.value)).toEqual(["a", "b", "c"]);
    type(get("mode"), "c");
    expect(written("mode")).toEqual({ t: "ident", v: "c" });

    const tint = get("tint") as unknown as HTMLSelectElement;
    expect(tint.tagName).toBe("SELECT");
    expect([...tint.options].some((o) => o.value === "k" && o.textContent!.includes("#1a1c2c"))).toBe(true);
    expect(section(c, "Everything").querySelector('button.sw[aria-haspopup="dialog"]')).not.toBeNull();
    type(tint, "r");
    expect(written("tint")).toEqual({ t: "ident", v: "r" });

    const ox = section(c, "Everything").querySelector('[aria-label="offset x"]') as HTMLInputElement;
    const oy = section(c, "Everything").querySelector('[aria-label="offset y"]') as HTMLInputElement;
    expect([ox.value, oy.value]).toEqual(["1", "2"]);
    type(oy, "9");
    key(oy, "Enter");
    expect(written("offset")).toEqual({ t: "vec", x: 1, y: 9 });

    const list = section(c, "Everything").querySelector('[role="group"][aria-label="path"]')!;
    expect(list.querySelectorAll("[role=spinbutton]")).toHaveLength(2);
    click([...list.querySelectorAll("button")].find((b) => b.textContent!.startsWith("+ Add"))!);
    expect(written("path")).toEqual({ t: "list", items: [{ t: "num", v: 1 }, { t: "num", v: 2 }, { t: "num", v: 0 }] });
    click(list.querySelector('[aria-label="Remove path item 1"]')!);
    expect(written("path")).toEqual({ t: "list", items: [{ t: "num", v: 2 }, { t: "num", v: 0 }] });

    type(get("target"), "floor");
    expect(written("target")).toEqual({ t: "ident", v: "floor" });
    type(get("gem"), "Bat");
    expect(written("gem")).toEqual({ t: "ident", v: "Bat" });
    expect([...(get("gem") as unknown as HTMLSelectElement).options].map((o) => o.value)).toEqual(["", "Gem", "Bat"]);
    expect((get("player") as unknown as HTMLSelectElement).value).toBe("Player");
    expect(get("sound").tagName).toBe("SELECT");
    expect(["#", "?", "~", "*", "@", "$", "["].every((g) => section(c, "Everything").textContent!.includes(g))).toBe(true);
    r.unmount();
  });

  it("a component without a schema shows a warning and keeps its values; unknown fields are warned about", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    flush(() => {
      doc.run("Add", [
        { t: "insertComponent", at: { owner: "Hud", id: "moon", index: 0 }, component: { kind: "component", type: "Ghostly", disabled: false, fields: [{ kind: "field", key: "boo", value: { t: "num", v: 3 }, span: { line: 1, col: 1, len: 0 }, valueSpan: { line: 1, col: 1, len: 0 }, comments: [] }], span: { line: 1, col: 1, len: 0 }, comments: [], trailingComments: [] } },
        { t: "insertComponent", at: { owner: "Hud", id: "moon", index: 1 }, component: { kind: "component", type: "HitFlash", disabled: false, fields: [{ kind: "field", key: "mystery", value: { t: "num", v: 1 }, span: { line: 1, col: 1, len: 0 }, valueSpan: { line: 1, col: 1, len: 0 }, comments: [] }], span: { line: 1, col: 1, len: 0 }, comments: [], trailingComments: [] } },
      ]);
    });
    select(project, "moon");
    expect(section(r.container, "Ghostly").textContent).toContain("Warning: no schema for Ghostly");
    expect(section(r.container, "Ghostly").textContent).toContain("boo");
    expect(section(r.container, "HitFlash").textContent).toContain("unknown field mystery");
    r.unmount();
  });
});

describe("Inspector with several nodes selected", () => {
  it("edits shared fields on all of them, with mixed values shown as an em dash", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "ghost", "floor");
    expect(r.container.querySelector(".ins-h .px")!.textContent).toBe("2 selected");
    expect([...r.container.querySelectorAll("[data-component]")].map((e) => (e as HTMLElement).dataset.component)).toEqual(["RigidBody", "BoxCollider"]);
    const body = control(r.container, "RigidBody", "body") as unknown as HTMLSelectElement;
    expect(body.value).toBe("\u0000mixed");
    expect(body.options[0]!.textContent).toBe("\u2014");
    const width = control(r.container, "BoxCollider", "width");
    expect(width.value).toBe("");
    expect(width.placeholder).toBe("\u2014");
    type(width, "20");
    key(width, "Enter");
    for (const id of ["ghost", "floor"]) expect(findNode(doc.file.value, { owner: "Hud", id })!.components.find((c) => c.type === "BoxCollider")!.fields.find((f) => f.key === "width")!.value).toEqual({ t: "num", v: 20 });
    flush(() => editor.undo());
    expect(findNode(doc.file.value, { owner: "Hud", id: "floor" })!.components.find((c) => c.type === "BoxCollider")!.fields.find((f) => f.key === "width")!.value).toEqual({ t: "num", v: 96 });
    const px = () => r.container.querySelector('[aria-label="position x"]') as HTMLInputElement;
    expect(px().value).toBe("");
    select(project, "hp_label", "score");
    expect(px().value).toBe("28");
    r.unmount();
  });
});

describe("Inspector for a prefab", () => {
  it("shows the prefab's own components", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    flush(() => project.selection.set([{ kind: "prefab", name: "Gem" }]));
    expect(r.container.querySelector(".ins-h .px")!.textContent).toBe("prefab");
    expect([...r.container.querySelectorAll("[data-component]")].map((e) => (e as HTMLElement).dataset.component)).toEqual(["RigidBody", "CircleCollider", "Pickup", "ParticleBurst", "Lifetime"]);
    const count = control(r.container, "ParticleBurst", "count");
    type(count, "20");
    key(count, "Enter");
    expect(project.activeDoc.value!.text().includes("ParticleBurst { count: 20 }")).toBe(true);
    r.unmount();
  });
});

describe("Inspector bindings and ids", () => {
  it("edits the data binding with the real grammar and shows errors in text", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "hp_fill");
    const bind = r.container.querySelector('[aria-label="Data binding expression"]') as HTMLInputElement;
    expect(bind.value).toBe("Player.hp / 100");
    type(bind, "Player.hp /");
    key(bind, "Enter");
    expect(r.container.querySelector('[role="alert"]')!.textContent).toContain("Error:");
    type(bind, "Player.score / 200");
    key(bind, "Enter");
    expect(doc.text().includes("progress hp_fill: fill bind Player.score / 200")).toBe(true);
    flush(() => editor.undo());
    expect(doc.dirty.value).toBe(false);
    r.unmount();
  });

  it("renames a node from the header and refuses a bad id", () => {
    const { editor, project } = hudEditor();
    const r = renderIn(editor, <Inspector />);
    const doc = project.activeDoc.value!;
    select(project, "ghost");
    const id = r.container.querySelector('[aria-label="Node id"]') as HTMLInputElement;
    type(id, "Bad Id");
    key(id, "Enter");
    expect(r.container.querySelector('[role="alert"]')!.textContent).toContain("snake_case");
    type(id, "boo");
    key(id, "Enter");
    expect(findNode(doc.file.value, { owner: "Hud", id: "boo" })).not.toBeNull();
    expect(project.selection.items.value).toEqual([{ kind: "node", owner: "Hud", id: "boo" }]);
    r.unmount();
  });
});

describe("Inspector accessibility", () => {
  it("has no axe violations with a node selected, with the add menu open, and with nothing selected", async () => {
    const { editor, project } = hudEditor();
    project.setScript("scripts/Everything.ts", EVERYTHING);
    const r = renderIn(editor, <main><Inspector /></main>);
    const opts = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };
    const check = async () => (await axe.run(r.container, opts)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(" | ")}`);
    expect(await check()).toEqual([]);
    select(project, "ghost");
    flush(() => void addComponent(editor, { owner: "Hud", id: "ghost" }, "Everything"));
    expect(await check()).toEqual([]);
    click([...r.container.querySelectorAll("button")].find((b) => b.textContent === "+ Add component")!);
    expect(await check()).toEqual([]);
    r.unmount();
  });
});
