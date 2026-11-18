// @vitest-environment happy-dom
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import type { TimelineNode } from "@griddle/lang";
import { hudEditor, renderIn } from "../test-editor";
import { click, flush, key, settle, type } from "../test-utils";
import { AnimateDock } from "./AnimateDock";
import { addTransition, parseLayout } from "./machine-model";
import type { MachineNode } from "@griddle/lang";

/** A canvas context that accepts every call, so painting can run in a DOM without canvases. */
function stubCanvas(): () => void {
  const orig = HTMLCanvasElement.prototype.getContext;
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : () => undefined),
    set: (t, k: string, v) => {
      t[k] = v;
      return true;
    },
  });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  return () => void (HTMLCanvasElement.prototype.getContext = orig);
}

const opts = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };

function mount() {
  const c = stubCanvas();
  const h = hudEditor();
  h.editor.layout.mode.value = "animate";
  const r = renderIn(h.editor, <AnimateDock />);
  const doc = h.project.activeDoc.value!;
  const q = <T extends Element = HTMLElement>(s: string) => r.container.querySelector<T>(s)!;
  // menus and popovers render in a portal on document.body
  const qa = <T extends Element = HTMLElement>(s: string) => [...(s.includes("menuitem") ? document.body : r.container).querySelectorAll<T>(s)];
  const tl = (name = "idle_float") => doc.file.value.decls.find((d): d is TimelineNode => d.kind === "timeline" && d.name === name)!;
  const machine = () => doc.file.value.decls.find((d): d is MachineNode => d.kind === "machine")!;
  const done = async () => {
    await settle();
    r.unmount();
    c();
  };
  return { ...h, r, q, qa, doc, tl, machine, done };
}

const grid = (m: ReturnType<typeof mount>) => m.q('[data-testid="key-grid"]');
const activeLabel = (m: ReturnType<typeof mount>) => m.q(`#${grid(m).getAttribute("aria-activedescendant")!}`).getAttribute("aria-label");

describe("the dock", () => {
  it("has a Timeline and a State machine tab, the Timeline one showing, and a Play button", async () => {
    const m = mount();
    expect(m.qa('[role="tablist"] [role="tab"]').map((t) => t.textContent)).toEqual(["Timeline", "State machine"]);
    expect(m.q('[role="tab"][aria-selected="true"]').textContent).toBe("Timeline");
    expect(m.q('[role="tabpanel"]').getAttribute("aria-labelledby")).toBe("tab-timeline");
    const play = m.qa("button").find((b) => b.textContent?.startsWith("Play"))!;
    expect(play.getAttribute("aria-pressed")).toBe("false");
    click(play);
    expect(m.editor.animate.preview.value).toBe("timeline");
    expect(m.qa("button").find((b) => b.textContent?.startsWith("Stop"))!.getAttribute("aria-pressed")).toBe("true");
    click(m.qa("button").find((b) => b.textContent?.startsWith("Stop"))!);
    expect(m.editor.animate.preview.value).toBe("off");
    await m.done();
  });

  it("the tabs follow the arrow keys, and Play is off while the scene plays", async () => {
    const m = mount();
    const tab = m.qa('[role="tab"]')[0]!;
    tab.focus();
    key(tab, "ArrowRight");
    expect(m.editor.animate.tab.value).toBe("machine");
    expect(m.q('[role="tabpanel"]').getAttribute("aria-labelledby")).toBe("tab-machine");
    flush(() => void (m.editor.play.state.value = "playing"));
    expect(m.qa<HTMLButtonElement>("button").find((b) => b.textContent?.startsWith("Play"))!.disabled).toBe(true);
    flush(() => void (m.editor.play.state.value = "stopped"));
    await m.done();
  });
});

describe("the timeline panel", () => {
  it("shows the timeline's settings, its tracks with glyphs, and the key grid as an ARIA grid", async () => {
    const m = mount();
    expect(m.q<HTMLSelectElement>('select[aria-label="Timeline"]').value).toBe("idle_float");
    expect(m.qa('select[aria-label="Timeline"] option').map((o) => o.textContent)).toEqual(["idle_float", "hurt_flash", "low_blink"]);
    expect(m.q<HTMLInputElement>('input[aria-label="Frames"]').value).toBe("16");
    expect(m.q<HTMLInputElement>('input[aria-label="FPS"]').value).toBe("8");
    expect(m.q<HTMLInputElement>('input[aria-label="Loop"]').checked).toBe(true);
    const rows = m.qa('[role="list"][aria-label="Tracks"] [role="listitem"]');
    expect(rows.map((r) => r.textContent)).toEqual(["#ghost > framex", "#moon > yx"]);
    expect(rows[0]!.getAttribute("aria-current")).toBe("true");
    const g = grid(m);
    expect(g.getAttribute("role")).toBe("grid");
    expect(g.getAttribute("aria-rowcount")).toBe("2");
    expect(g.getAttribute("aria-colcount")).toBe("16");
    expect(g.getAttribute("tabindex")).toBe("0");
    expect(m.q('[role="grid"] [role="row"] [role="gridcell"]').getAttribute("aria-label")).toBe("ghost frame, frame 0, key value 0");
    expect(m.q('[data-testid="frame-readout"]').getAttribute("aria-label")).toBe("Frame 0 of 16");
    await m.done();
  });

  it("the arrow keys move the one cell of the grid, and its name says track, frame and value", async () => {
    const m = mount();
    const g = grid(m);
    g.focus();
    key(g, "ArrowRight");
    key(g, "ArrowRight");
    key(g, "ArrowRight");
    key(g, "ArrowRight");
    expect(activeLabel(m)).toBe("ghost frame, frame 4, key value 1");
    key(g, "ArrowDown");
    expect(activeLabel(m)).toBe("moon y, frame 4, holds 0");
    expect(m.qa('[role="gridcell"]')).toHaveLength(1);
    expect(m.q('[data-testid="frame-readout"]').getAttribute("aria-label")).toBe("Frame 4 of 16");
    const e = key(g, "k");
    expect(e.defaultPrevented).toBe(true);
    expect(m.tl().tracks[1]!.keys.map((k) => k.frame)).toEqual([0, 4, 8]);
    expect(activeLabel(m)).toBe("moon y, frame 4, key value 0");
    key(g, "Delete");
    expect(m.tl().tracks[1]!.keys.map((k) => k.frame)).toEqual([0, 8]);
    await m.done();
  });

  it("Space in the grid plays the timeline and does not reach the scene's play shortcut", async () => {
    const m = mount();
    const g = grid(m);
    g.focus();
    const seen: string[] = [];
    const onKey = (e: KeyboardEvent) => seen.push(e.key);
    window.addEventListener("keydown", onKey);
    const e = key(g, " ");
    window.removeEventListener("keydown", onKey);
    expect(e.defaultPrevented).toBe(true);
    expect(seen).toEqual([]);
    expect(m.editor.animate.preview.value).toBe("timeline");
    key(g, "Escape");
    expect(m.editor.animate.preview.value).toBe("off");
    await m.done();
  });

  it("changing the length, the frame rate and loop edits the timeline; Record and Onion are switches", async () => {
    const m = mount();
    type(m.q<HTMLInputElement>('input[aria-label="Frames"]'), "20");
    expect(m.tl().frames).toBe(20);
    type(m.q<HTMLInputElement>('input[aria-label="FPS"]'), "12");
    expect(m.tl().fps).toBe(12);
    click(m.q('input[aria-label="Loop"]'));
    expect(m.tl().loop).toBe(false);
    // An empty or invalid value changes nothing.
    type(m.q<HTMLInputElement>('input[aria-label="Frames"]'), "");
    expect(m.tl().frames).toBe(20);
    type(m.q<HTMLInputElement>('input[aria-label="Frames"]'), "0");
    expect(m.tl().frames).toBe(20);
    const rec = m.qa("button").find((b) => b.textContent === "Record")!;
    expect(rec.getAttribute("aria-pressed")).toBe("false");
    click(rec);
    expect(m.editor.animate.record.value).toBe(true);
    expect(rec.getAttribute("aria-pressed")).toBe("true");
    const onion = m.qa("button").find((b) => b.textContent === "Onion")!;
    click(onion);
    expect(m.editor.animate.onion.value.on).toBe(true);
    type(m.q<HTMLInputElement>('input[aria-label="Before"]'), "3");
    expect(m.editor.animate.onion.value.before).toBe(3);
    // One undo step per setting changed in a burst.
    await m.done();
  });

  it("removing a track, switching timelines and making a new one", async () => {
    const m = mount();
    click(m.q('button[aria-label="Remove track moon y"]'));
    expect(m.tl().tracks.map((t) => t.node)).toEqual(["ghost"]);
    const sel = m.q<HTMLSelectElement>('select[aria-label="Timeline"]');
    type(sel, "hurt_flash");
    expect(m.editor.animate.timeline.value).toBe("hurt_flash");
    expect(m.qa('[role="list"][aria-label="Tracks"] [role="listitem"]').map((r) => r.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("message > text")]));
    click(m.qa("button").find((b) => b.textContent === "New")!);
    expect(m.editor.animate.timeline.value).toBe("anim");
    expect(m.qa('[role="listitem"]')).toHaveLength(0);
    // No tracks: the grid still has a row and a cell, so it stays a valid grid.
    expect(m.qa('[role="grid"] [role="row"] [role="gridcell"]')).toHaveLength(1);
    expect(m.q('[role="gridcell"]').getAttribute("aria-label")).toBe("frame 0, no tracks");
    await m.done();
  });

  it("the + Track menu offers the selected node's properties that have no track yet", async () => {
    const m = mount();
    const add = () => m.qa<HTMLButtonElement>("button").find((b) => b.textContent === "+ Track")!;
    expect(add().disabled).toBe(true);
    flush(() => m.project.selection.set([{ kind: "node", owner: "Hud", id: "ghost" }]));
    expect(add().disabled).toBe(false);
    click(add());
    const items = m.qa('[role="menuitem"]').map((i) => i.textContent);
    expect(items.some((t) => t?.includes("ghost > x"))).toBe(true);
    expect(items.some((t) => t?.includes("ghost > frame"))).toBe(false);
    click(m.qa('[role="menuitem"]').find((i) => i.textContent?.includes("ghost > y"))!);
    expect(m.tl().tracks.map((t) => t.prop)).toEqual(["frame", "y", "y"]);
    await m.done();
  });

  it("has no axe violations", async () => {
    const m = mount();
    flush(() => m.project.selection.set([{ kind: "node", owner: "Hud", id: "ghost" }]));
    const result = await axe.run(m.r.container, opts);
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`)).toEqual([]);
    await m.done();
  });
});

describe("the state machine tab", () => {
  const open = (m: ReturnType<typeof mount>) => click(m.qa('[role="tab"]')[1]!);
  const node = (m: ReturnType<typeof mount>, id: string) => m.q<SVGGElement>(`[data-node="${id}"]`);
  const edge = (m: ReturnType<typeof mount>, i: number) => m.q<SVGGElement>(`[data-edge="${i}"]`);

  it("draws Entry, Any and every state, an edge per transition with its order and trigger, and the machine's problems", async () => {
    const m = mount();
    open(m);
    expect(m.qa("[data-node]").map((n) => n.getAttribute("data-node"))).toEqual(["@entry", "@any", "idle", "low", "hurt"]);
    expect(m.qa("[data-edge]").filter((e) => e.getAttribute("data-edge") !== "-1")).toHaveLength(4);
    expect(node(m, "low").getAttribute("aria-label")).toBe("State low, plays idle_float, low_blink");
    expect(node(m, "idle").getAttribute("aria-label")).toContain("initial state");
    expect(edge(m, 1).getAttribute("aria-label")).toBe("Transition idle to low, when Player.hp < 25, order 1");
    expect(edge(m, 0).getAttribute("aria-label")).toBe("Transition any state to hurt, on Player.isHurt, order 1");
    expect(m.q(".mp-bar").textContent).toContain("no problems");
    expect(m.q("svg.mg").getAttribute("shape-rendering")).toBe("crispEdges");
    await m.done();
  });

  it("every node and edge is focusable (Tab cycles them), and focus selects", async () => {
    const m = mount();
    open(m);
    for (const el of m.qa("[data-node], [data-edge]").filter((e) => e.getAttribute("data-edge") !== "-1")) expect(el.getAttribute("tabindex")).toBe("0");
    flush(() => node(m, "low").dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    expect(node(m, "low").getAttribute("aria-pressed")).toBe("true");
    await m.done();
  });

  it("arrow keys nudge a node by a grid step, saved in the file as an @editor comment, one undo step per burst", async () => {
    const m = mount();
    open(m);
    const before = m.doc.text();
    expect(before).not.toContain("@editor");
    key(node(m, "low"), "ArrowRight");
    key(node(m, "low"), "ArrowRight");
    key(node(m, "low"), "ArrowDown", { shiftKey: true });
    const layout = parseLayout(m.machine());
    expect(layout.low).toEqual({ x: 424, y: 56 });
    expect(m.doc.text()).toContain("// @editor {");
    expect(m.doc.text().match(/@editor/g)).toHaveLength(1);
    m.doc.undo();
    expect(m.doc.text()).toBe(before);
    await m.done();
  });

  it("Delete removes a state and its transitions, T then Enter on another state draws a transition, I makes a state initial", async () => {
    const m = mount();
    open(m);
    key(node(m, "hurt"), "i");
    expect(m.machine().initials[0]!.name).toBe("hurt");
    key(node(m, "idle"), "t");
    key(node(m, "hurt"), "Enter");
    expect(m.machine().transitions.filter((t) => t.from === "idle" && t.to === "hurt")).toHaveLength(1);
    // The new transition's trigger editor opened.
    expect(m.q('[role="dialog"][aria-label="Edit transition"]')).not.toBeNull();
    key(m.q('input[aria-label="Condition"]'), "Escape");
    expect(m.qa('[role="dialog"]')).toHaveLength(0);
    key(node(m, "low"), "Delete");
    expect(m.machine().states.map((s) => s.name)).toEqual(["idle", "hurt"]);
    expect(m.machine().transitions.every((t) => t.from !== "low" && t.to !== "low")).toBe(true);
    await m.done();
  });

  it("Alt+arrows on an edge change its order, Delete removes it, Enter opens its condition", async () => {
    const m = mount();
    open(m);
    // Two transitions leave `idle`.
    const two = addTransition(m.machine(), "idle", "hurt").machine;
    flush(() => void m.doc.run("Add", [{ t: "replaceMachine", name: two.name, value: two }]));
    const first = m.machine().transitions.findIndex((t) => t.from === "idle");
    expect(edge(m, first + 1).getAttribute("aria-label")).toContain("order 2");
    key(edge(m, first), "ArrowDown", { altKey: true });
    expect(m.machine().transitions[first]!.to).toBe("hurt");
    expect(edge(m, first + 1).getAttribute("aria-label")).toContain("idle to low");
    key(edge(m, first + 1), "Enter");
    expect(m.q('[role="dialog"]')).not.toBeNull();
    expect(m.q<HTMLInputElement>('input[aria-label="Condition"]').value).toBe("Player.hp < 25");
    key(m.q('input[aria-label="Condition"]'), "Escape");
    key(edge(m, first), "Delete");
    expect(m.machine().transitions.some((t) => t.from === "idle" && t.to === "hurt")).toBe(false);    await m.done();
  });

  it("the condition editor validates as you type, suggests view model paths, and applies a valid condition", async () => {
    const m = mount();
    open(m);
    key(edge(m, 1), "Enter");
    const input = () => m.q<HTMLInputElement>('input[aria-label="Condition"]');
    const apply = () => m.qa<HTMLButtonElement>("button").find((b) => b.textContent === "Apply")!;
    expect(input().value).toBe("Player.hp < 25");
    expect(apply().disabled).toBe(false);
    type(input(), "Player.hp <");
    expect(apply().disabled).toBe(true);
    expect(m.q(".cond-problems").textContent).toMatch(/error/);
    expect(input().getAttribute("aria-invalid")).toBe("true");
    type(input(), "Player.nope < 3");
    expect(apply().disabled).toBe(true);
    expect(m.q(".cond-problems").textContent).toMatch(/no property/);
    // Suggestions.
    type(input(), "Player.h");
    const opts2 = m.qa('[role="option"]').map((o) => o.textContent);
    expect(opts2.some((t) => t?.startsWith("Player.hp"))).toBe(true);
    expect(input().getAttribute("aria-expanded")).toBe("true");
    key(input(), "ArrowDown");
    expect(input().getAttribute("aria-activedescendant")).toMatch(/opt-0$/);
    key(input(), "Tab");
    expect(input().value).toBe("Player.hp");
    type(input(), "Player.hp < 50");
    expect(apply().disabled).toBe(false);
    key(input(), "Enter");
    expect(m.machine().transitions[1]!.trigger).toMatchObject({ kind: "when" });
    expect(m.doc.text()).toContain("idle -> low  when Player.hp < 50");
    expect(m.qa('[role="dialog"]')).toHaveLength(0);
    m.doc.undo();
    expect(m.doc.text()).toContain("when Player.hp < 25");
    await m.done();
  });

  it("the trigger kind can change to on, after end and after a delay", async () => {
    const m = mount();
    open(m);
    key(edge(m, 1), "Enter");
    const kind = () => m.q<HTMLSelectElement>('select[aria-label="What makes it fire"]');
    type(kind(), "on");
    type(m.q<HTMLSelectElement>('select[aria-label="Trigger"]'), "Player.isHurt");
    click(m.qa("button").find((b) => b.textContent === "Apply")!);
    expect(m.machine().transitions[1]!.trigger).toMatchObject({ kind: "on" });
    key(edge(m, 1), "Enter");
    type(kind(), "afterMs");
    type(m.q<HTMLInputElement>('input[aria-label="Delay in milliseconds"]'), "250");
    click(m.qa("button").find((b) => b.textContent === "Apply")!);
    expect(m.machine().transitions[1]!.trigger).toEqual({ kind: "afterMs", ms: 250 });
    key(edge(m, 1), "Enter");
    type(kind(), "afterEnd");
    click(m.qa("button").find((b) => b.textContent === "Apply")!);
    expect(m.machine().transitions[1]!.trigger.kind).toBe("afterEnd");
    await m.done();
  });

  it("highlights the active state and the last fired transition from the live state", async () => {
    const m = mount();
    open(m);
    expect(m.qa(".mg-node.active")).toHaveLength(0);
    flush(() => void (m.editor.animate.live.value = new Map([["Hud_Logic", { state: "low", transition: 1 }]])));
    expect(m.qa(".mg-node.active").map((n) => n.getAttribute("data-node"))).toEqual(["low"]);
    expect(node(m, "low").getAttribute("aria-current")).toBe("true");
    expect(m.qa(".mg-edge.fired").map((n) => n.getAttribute("data-edge"))).toEqual(["1"]);
    expect(edge(m, 1).getAttribute("aria-label")).toContain("last fired");
    await m.done();
  });

  it("shows validation problems on the node or edge they belong to", async () => {
    const m = mount();
    open(m);
    // A state nothing leads to is unreachable.
    click(m.qa("button").find((b) => b.textContent === "+ State")!);
    const lone = m.machine().states.at(-1)!.name;
    expect(node(m, lone).getAttribute("aria-label")).toMatch(/warning: state `?state`? can never be reached|can never be reached/);
    expect(node(m, lone).querySelector(".flag")).not.toBeNull();
    expect(m.q(".mp-bar").textContent).toMatch(/1 problem/);
    await m.done();
  });

  it("the List view is an accessible alternative: tables of states and transitions, all editable", async () => {
    const m = mount();
    open(m);
    click(m.qa("button").find((b) => b.textContent === "List")!);
    const states = m.q('table[aria-label="States of Hud_Logic"]');
    const trans = m.q('table[aria-label="Transitions of Hud_Logic"]');
    expect(states.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(trans.querySelectorAll("tbody tr")).toHaveLength(4);
    expect([...trans.querySelectorAll("thead th")].map((t) => t.textContent)).toEqual(["Order", "From", "To", "Fires", "Actions"]);
    // Change where a transition goes.
    type(m.q<HTMLSelectElement>('select[aria-label="Transition 2 to"]'), "hurt");
    expect(m.machine().transitions[1]!.to).toBe("hurt");
    // Reorder, delete.
    click(m.q('button[aria-label="Move transition 3 earlier"]'));
    expect(m.machine().transitions.map((t) => `${t.from}>${t.to}`)).toEqual(["*>hurt", "idle>hurt", "low>idle", "hurt>idle"]);
    click(m.q('button[aria-label="Delete transition 4"]'));
    expect(m.machine().transitions).toHaveLength(3);
    // Add a state's timeline, change the initial state, add a transition by the form.
    type(m.q<HTMLSelectElement>('select[aria-label="Add a timeline to hurt"]'), "idle_float");
    expect(m.machine().states.find((s) => s.name === "hurt")!.plays.map((p) => p.name)).toEqual(["hurt_flash", "idle_float"]);
    click(m.q('button[aria-label="hurt is the initial state"]'));
    expect(m.machine().initials[0]!.name).toBe("hurt");
    click(m.qa("button").find((b) => b.textContent === "Add transition")!);
    expect(m.machine().transitions).toHaveLength(4);
    expect(m.q('[role="dialog"], .cond')).not.toBeNull();
    await m.done();
  });

  it("the inputs panel lists the view models, with Fire off until something runs", async () => {
    const m = mount();
    open(m);
    const panel = m.q('[role="group"][aria-label="Inputs"]');
    expect(panel.textContent).toContain("hp");
    expect(panel.textContent).toContain("72");
    const fire = panel.querySelector<HTMLButtonElement>('button[aria-label="Fire Player.isHurt"]')!;
    expect(fire.disabled).toBe(true);
    // While the scene plays in the editor's frame, Fire goes to it.
    const fired: string[] = [];
    flush(() => m.editor.live.attach({ setData: () => undefined, fire: (p) => void fired.push(p) }));
    expect(fire.disabled).toBe(false);
    click(fire);
    expect(fired).toEqual(["Player.isHurt"]);
    flush(() => m.editor.live.detach());
    await m.done();
  });

  it("has no axe violations in the graph, with the condition editor open, and in the list", async () => {
    const m = mount();
    open(m);
    let result = await axe.run(m.r.container, opts);
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`)).toEqual([]);
    key(edge(m, 1), "Enter");
    result = await axe.run(m.r.container, opts);
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`)).toEqual([]);
    key(m.q('input[aria-label="Condition"]'), "Escape");
    click(m.qa("button").find((b) => b.textContent === "List")!);
    result = await axe.run(m.r.container, opts);
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 100)).join(" | ")}`)).toEqual([]);
    await m.done();
  });
});
