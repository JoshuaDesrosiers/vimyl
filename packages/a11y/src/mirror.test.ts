/** The DOM mirror (R1) and focus/activation (R2.1, R2.3), on the fake DOM. */
import { describe, expect, it } from "vitest";
import { Accessible } from "./accessible";
import { HIDE_DELAY_MS } from "./mirror";
import { INPUT } from "./node-inputs";
import { loadA11y, type FakeElement } from "./test-support";

const el = (t: ReturnType<typeof loadA11y>, id: string): FakeElement => t.a11y.mirror.elementOf(t.scene.find(id)!) as FakeElement;
const comp = (t: ReturnType<typeof loadA11y>, id: string): Accessible => t.scene.find(id)!.get(Accessible)!;

/** The mirror's own elements in DOM order, without the live regions. */
const mirrored = (t: ReturnType<typeof loadA11y>): FakeElement[] => (t.a11y.mirror.container as FakeElement).children.filter((c) => !c.className.startsWith("griddle-live"));

describe("elements per role (R1.1)", () => {
  it("every role gets a real element with its name, in scene order", () => {
    const t = loadA11y();
    t.advance(2);
    const kids = mirrored(t);
    expect(kids.map((k) => k.tag)).toEqual(["div", "div", "p", "button", "button"]);
    expect(kids.map((k) => k.className)).toEqual(["griddle-a11y-img", "griddle-a11y-progressbar", "griddle-a11y-text", "griddle-a11y-button", "griddle-a11y-checkbox"]);
    expect(el(t, "gem").attr("role")).toBe("img");
    expect(el(t, "gem").attr("aria-label")).toBe("Gem");
    expect(el(t, "hp_fill").attr("role")).toBe("progressbar");
    expect(el(t, "hp_fill").attr("aria-label")).toBe("Health");
    expect(el(t, "score").textContent).toBe("SCORE 120");
    expect(el(t, "jump_btn").textContent).toBe("Jump");
    expect(el(t, "jump_btn").attr("type")).toBe("button");
    expect(el(t, "sound_box").attr("role")).toBe("checkbox");
    expect(el(t, "sound_box").attr("aria-checked")).toBe("false");
    expect(t.a11y.mirror.count).toBe(5);
  });

  it("text, heading and dialog roles; the name falls back to the text or the id", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {
  text title at 4,4 "Hello" { Accessible { role: heading } }
  rect panel_box at 0,0 size 20x20 fill=s { Accessible { role: dialog } }
  text note at 4,30 "Plain" { Accessible { role: text } }
  rect unnamed_thing at 0,40 size 4x4 fill=w { Accessible { role: button } }
}`);
    t.advance(2);
    expect(el(t, "title").tag).toBe("h2");
    expect(el(t, "title").textContent).toBe("Hello");
    expect(el(t, "title").attr("aria-level")).toBe("2");
    expect(el(t, "panel_box").attr("role")).toBe("dialog");
    expect(el(t, "panel_box").attr("aria-label")).toBe("panel box");
    expect(el(t, "note").textContent).toBe("Plain");
    expect(el(t, "unnamed_thing").textContent).toBe("unnamed thing");
  });

  it("role none, hidden and a disabled component leave a node out of the tree", () => {
    const t = loadA11y();
    t.advance(2);
    comp(t, "gem").role = "none";
    comp(t, "jump_btn").hidden = true;
    t.advance();
    expect(el(t, "gem").hidden).toBe(true);
    expect(el(t, "jump_btn").hidden).toBe(true);
    comp(t, "jump_btn").hidden = false;
    t.advance();
    expect(el(t, "jump_btn").hidden).toBe(false);
    t.scene.find("jump_btn")!.get(Accessible)!.enabled = false;
    t.advance(2);
    expect(t.a11y.mirror.elementOf(t.scene.find("jump_btn")!)).toBeNull();
    expect(mirrored(t).some((k) => k.className === "griddle-a11y-button")).toBe(false);
  });

  it("a role change replaces the element", () => {
    const t = loadA11y();
    t.advance(2);
    const before = el(t, "jump_btn");
    comp(t, "jump_btn").role = "heading";
    t.advance(2);
    const after = el(t, "jump_btn");
    expect(after).not.toBe(before);
    expect(after.tag).toBe("h2");
    expect(before.parent).toBeNull();
  });

  it("description is a hidden element the control points at; clearing it removes both", () => {
    const t = loadA11y();
    t.advance(2);
    comp(t, "jump_btn").description = "Makes the ghost jump";
    t.advance();
    const id = el(t, "jump_btn").attr("aria-describedby")!;
    const desc = mirrored(t).find((k) => k.id === id)!;
    expect(desc.textContent).toBe("Makes the ghost jump");
    comp(t, "jump_btn").description = "";
    t.advance();
    expect(el(t, "jump_btn").attr("aria-describedby")).toBeUndefined();
    expect(desc.parent).toBeNull();
  });

  it("elements are invisible but never display:none, and only controls take pointer events (design)", () => {
    const t = loadA11y();
    t.advance(2);
    expect(el(t, "gem").style.opacity).toBe("0");
    expect(el(t, "gem").style.pointerEvents).toBe("none");
    expect(el(t, "jump_btn").style.pointerEvents).toBe("auto");
    expect(el(t, "sound_box").style.pointerEvents).toBe("auto");
    expect(t.a11y.mirror.container.style.pointerEvents).toBe("none");
    for (const k of mirrored(t)) expect(k.style.opacity).toBe("0");
  });
});

describe("values (R1.2)", () => {
  it("progressbar has valuenow, valuemin and valuemax from the node's own progress", () => {
    const t = loadA11y();
    t.advance(2);
    const bar = el(t, "hp_fill");
    expect([bar.attr("aria-valuenow"), bar.attr("aria-valuemin"), bar.attr("aria-valuemax")]).toEqual(["72", "0", "100"]);
    t.vm.hp = 30;
    t.advance();
    expect(bar.attr("aria-valuenow")).toBe("30");
  });

  it("valueMin and valueMax map the 0..1 fill onto the author's scale", () => {
    const t = loadA11y();
    t.advance(2);
    const c = comp(t, "hp_fill");
    c.valueMin = 10;
    c.valueMax = 20;
    t.advance();
    const bar = el(t, "hp_fill");
    expect(bar.attr("aria-valuemin")).toBe("10");
    expect(bar.attr("aria-valuemax")).toBe("20");
    expect(Number(bar.attr("aria-valuenow"))).toBeCloseTo(10 + 0.72 * 10, 2);
  });

  it("the mirror reads what the binding graph wrote this frame, so it cannot disagree with the picture", () => {
    const t = loadA11y();
    t.advance(2);
    for (const hp of [0, 1, 55, 100]) {
      t.vm.hp = hp;
      t.scene.advance(1 / 60);
      t.a11y.update();
      expect(Number(el(t, "hp_fill").attr("aria-valuenow"))).toBeCloseTo(hp, 1);
      expect(t.scene.find("hp_fill")!.value * 100).toBeCloseTo(hp, 1);
    }
  });

  it("a checkbox follows `checked`, and a click toggles it", () => {
    const t = loadA11y();
    t.advance(2);
    el(t, "sound_box").fire("click", { detail: 1 });
    t.advance();
    expect(comp(t, "sound_box").checked).toBe(true);
    expect(el(t, "sound_box").attr("aria-checked")).toBe("true");
    el(t, "sound_box").fire("click", { detail: 0 });
    t.advance();
    expect(el(t, "sound_box").attr("aria-checked")).toBe("false");
  });
});

describe("position (R1.4)", () => {
  it("each element sits over its node's rectangle, scaled by the integer upscale", () => {
    const t = loadA11y();
    t.advance(2);
    const s = (id: string): string[] => [el(t, id).style.left, el(t, id).style.top, el(t, id).style.width, el(t, id).style.height];
    expect(s("gem")).toEqual(["50px", "50px", "25px", "25px"]);
    expect(s("jump_btn")).toEqual(["20px", "250px", "100px", "50px"]);
    // The progress bar's track is the inside of its nine-slice parent: (38+2, 32+2), 48 x 2.
    expect(s("hp_fill")).toEqual(["200px", "170px", "240px", "10px"]);
  });

  it("fractional DPR: CSS pixels are device pixels divided by the ratio, offsets are the layout's", () => {
    const t = loadA11y();
    t.a11y.mirror.setView({ scale: 4, dpr: 1.25, offsetX: 10, offsetY: 5, left: 3, top: 7, cssW: 320, cssH: 240 });
    t.advance(2);
    // gem at 10,10: (10 + 10*4) / 1.25 = 40, (5 + 10*4) / 1.25 = 36, size 5*4/1.25 = 16
    expect([el(t, "gem").style.left, el(t, "gem").style.top, el(t, "gem").style.width]).toEqual(["40px", "36px", "16px"]);
    expect([t.a11y.mirror.container.style.left, t.a11y.mirror.container.style.width]).toEqual(["3px", "320px"]);
  });

  it("follows the camera and a moving node, and nothing else", () => {
    const t = loadA11y();
    t.advance(2);
    t.scene.find("gem")!.x += 2;
    t.advance();
    expect(el(t, "gem").style.left).toBe("60px");
    t.scene.camera.x = 4;
    t.advance();
    expect(el(t, "gem").style.left).toBe("40px");
  });
});

describe("dirty-only updates (R1.5)", () => {
  it("a frame in which nothing changed writes nothing to the DOM", () => {
    const t = loadA11y();
    t.advance(5);
    const before = t.doc.writes;
    t.advance(60);
    expect(t.doc.writes).toBe(before);
  });

  it("a change writes only what it changed", () => {
    const t = loadA11y();
    t.advance(5);
    let before = t.doc.writes;
    t.vm.hp = 40;
    t.advance();
    expect(t.doc.writes - before).toBe(1); // aria-valuenow
    before = t.doc.writes;
    t.scene.find("gem")!.y += 1;
    t.advance();
    expect(t.doc.writes - before).toBe(4); // left, top, width, height of one element (the box is placed as a whole)
    before = t.doc.writes;
    t.advance(10);
    expect(t.doc.writes).toBe(before);
  });
});

describe("hiding (R1.1)", () => {
  it("an inactive node leaves the tree at once; a node hidden with `visible` only after it stayed hidden", () => {
    const t = loadA11y();
    t.advance(2);
    t.scene.find("jump_btn")!.active = false;
    t.advance();
    // Deactivating a node disables its components, so its element is removed from the tree.
    expect(t.a11y.mirror.elementOf(t.scene.find("jump_btn")!)).toBeNull();
    expect(mirrored(t).some((k) => k.className === "griddle-a11y-button")).toBe(false);
    t.scene.find("jump_btn")!.active = true;
    t.advance(2);
    expect(el(t, "jump_btn").hidden).toBe(false);

    const bar = t.scene.find("hp_fill")!;
    bar.visible = false;
    t.advance(Math.floor((HIDE_DELAY_MS / 1000) * 60) - 5);
    expect(el(t, "hp_fill").hidden).toBe(false);
    t.advance(10);
    expect(el(t, "hp_fill").hidden).toBe(true);
    bar.visible = true;
    t.advance();
    expect(el(t, "hp_fill").hidden).toBe(false);
  });

  it("a blinking node stays in the tree, so a screen reader is not interrupted four times a second", () => {
    const t = loadA11y();
    t.advance(2);
    const bar = t.scene.find("hp_fill")!;
    const before = t.doc.writes;
    for (let i = 0; i < 120; i++) {
      bar.visible = i % 8 >= 4 ? true : false;
      t.advance();
    }
    expect(el(t, "hp_fill").hidden).toBe(false);
    // Nothing but the blink itself was written: no hidden toggles.
    expect(t.doc.writes - before).toBe(0);
  });
});

describe("live announcements (R1.3)", () => {
  const say = (t: ReturnType<typeof loadA11y>): string => t.a11y.mirror.live.polite.textContent ?? "";

  it("the first text is not announced; a change is, at once", () => {
    const t = loadA11y();
    t.advance(5);
    expect(t.a11y.mirror.live.written).toBe(0);
    t.vm.score = 130;
    t.advance();
    expect(say(t)).toBe("SCORE 130");
    expect(t.a11y.mirror.live.written).toBe(1);
  });

  it("at most one announcement per 500 ms per node, and the last text always arrives", () => {
    const t = loadA11y();
    t.advance(5);
    t.vm.score = 1;
    t.advance();
    for (let i = 2; i <= 6; i++) {
      t.vm.score = i;
      t.advance(3);
    }
    expect(t.a11y.mirror.live.written).toBe(1);
    expect(say(t)).toBe("SCORE 1");
    t.advance(30);
    expect(t.a11y.mirror.live.written).toBe(2);
    expect(say(t)).toBe("SCORE 6");
    t.advance(120);
    expect(t.a11y.mirror.live.written).toBe(2);
  });

  it("announce: off stays silent, assertive goes to the assertive region", () => {
    const t = loadA11y();
    t.advance(5);
    const c = comp(t, "score");
    c.announce = "off";
    t.vm.score = 5;
    t.advance(2);
    expect(t.a11y.mirror.live.written).toBe(0);
    // The text still reaches the element for people who read the page.
    expect(el(t, "score").textContent).toBe("SCORE 5");
    c.announce = "assertive";
    t.vm.score = 6;
    t.advance();
    expect(t.a11y.mirror.live.assertive.textContent).toBe("SCORE 6");
    expect(say(t)).toBe("");
  });
});

describe("focus and activation (R2.1, R2.3)", () => {
  it("controls are focusable; tabIndex orders them (0 is scene order, positive earlier)", () => {
    const t = loadA11y();
    t.advance(2);
    expect(el(t, "jump_btn").tabIndex).toBe(0);
    expect(el(t, "sound_box").tabIndex).toBe(0);
    expect(el(t, "gem").tabIndex).toBe(-1);
    comp(t, "sound_box").tabIndex = 1;
    t.advance();
    expect(el(t, "sound_box").tabIndex).toBe(1);
    // DOM order is scene order.
    const order = mirrored(t).filter((k) => k.tag === "button");
    expect(order[0]).toBe(el(t, "jump_btn"));
  });

  it("keyboard focus sets `focused` with the ring visible; blur clears it", () => {
    const t = loadA11y();
    t.advance(2);
    const slot = t.scene.find("jump_btn")!.slot;
    el(t, "jump_btn").focus();
    expect(t.a11y.inputs.focused(slot)).toBe(true);
    expect(t.a11y.inputs.focusSlot).toBe(slot);
    expect(t.a11y.inputs.focusVisible).toBe(true);
    el(t, "sound_box").focus();
    expect(t.a11y.inputs.focused(slot)).toBe(false);
    expect(t.a11y.inputs.focusSlot).toBe(t.scene.find("sound_box")!.slot);
  });

  it("focus that a pointer press caused does not show the ring", () => {
    const t = loadA11y();
    t.advance(2);
    el(t, "jump_btn").fire("pointerdown", { button: 0 });
    el(t, "jump_btn").focus();
    expect(t.a11y.inputs.focusVisible).toBe(false);
    el(t, "jump_btn").fire("pointerup", { button: 0 });
    el(t, "sound_box").focus();
    expect(t.a11y.inputs.focusVisible).toBe(true);
  });

  it("a click without a pointer (Enter, Space, assistive technology) sets hovered, pressed and focused for a whole frame", () => {
    const t = loadA11y();
    t.advance(2);
    const node = t.scene.find("jump_btn")!;
    const inputs = t.a11y.inputs;
    const seen: string[] = [];
    t.a11y.on("activate", (n) => seen.push(n.id));
    el(t, "jump_btn").fire("click", { detail: 0 });
    // What a script or machine sees during the next frame:
    t.scene.advance(1 / 60);
    expect([inputs.hovered(node.slot), inputs.pressed(node.slot), inputs.focused(node.slot)]).toEqual([true, true, true]);
    t.a11y.update();
    expect([inputs.hovered(node.slot), inputs.pressed(node.slot), inputs.focused(node.slot)]).toEqual([false, false, true]);
    expect(seen).toEqual(["jump_btn"]);
  });

  it("a press stays pressed while held, and lets go when the pointer capture is lost (released outside, window blurred)", () => {
    const t = loadA11y();
    t.advance(2);
    const node = t.scene.find("jump_btn")!;
    const b = el(t, "jump_btn");
    b.fire("pointerdown", { button: 0, pointerId: 1 } as never);
    t.scene.advance(1 / 60);
    expect(t.a11y.inputs.pressed(node.slot)).toBe(true);
    b.fire("pointerleave");
    t.scene.advance(1 / 60);
    expect(t.a11y.inputs.pressed(node.slot)).toBe(true);
    b.fire("lostpointercapture", { pointerId: 1 } as never);
    expect(t.a11y.inputs.pressed(node.slot)).toBe(false);
  });

  it("a pointer click gives the same flags through enter, down, up, and one click event (not two activations)", () => {
    const t = loadA11y();
    t.advance(2);
    const node = t.scene.find("jump_btn")!;
    const inputs = t.a11y.inputs;
    const log: [number, boolean][] = [];
    inputs.subscribe((slot, bit, on) => slot === node.slot && log.push([bit, on]));
    const seen: string[] = [];
    t.a11y.on("activate", (n) => seen.push(n.id));
    const b = el(t, "jump_btn");
    b.fire("pointerenter");
    b.fire("pointerdown", { button: 0 });
    b.focus();
    t.scene.advance(1 / 60);
    expect([inputs.hovered(node.slot), inputs.pressed(node.slot), inputs.focused(node.slot)]).toEqual([true, true, true]);
    b.fire("pointerup", { button: 0 });
    b.fire("click", { detail: 1 });
    t.a11y.update();
    b.fire("pointerleave");
    expect(log).toEqual([
      [INPUT.hovered, true],
      [INPUT.focused, true],
      [INPUT.pressed, true],
      [INPUT.pressed, false],
      [INPUT.hovered, false],
    ]);
    expect(seen).toEqual(["jump_btn"]);
  });

  it("a slider reports arrow keys as adjustments and keeps the key from scrolling the page", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {
  nineslice track: bar at 4,4 size 40x6 {
    progress knob: fill bind Player.hp / 100 { Accessible { role: slider  label: "Volume" } }
  }
}`);
    t.advance(2);
    const seen: number[] = [];
    t.a11y.on("adjust", (_n, _c, d) => seen.push(d));
    const s = el(t, "knob");
    expect(s.attr("role")).toBe("slider");
    expect(s.tabIndex).toBe(0);
    expect(s.fire("keydown", { key: "ArrowRight" })).toBe(true);
    s.fire("keydown", { key: "ArrowDown" });
    expect(s.fire("keydown", { key: "a" })).toBe(false);
    expect(seen).toEqual([1, -1]);
  });

  it("A11y.focus moves focus to a mirrored node", () => {
    const t = loadA11y();
    t.advance(2);
    expect(t.a11y.focus(t.scene.find("jump_btn")!)).toBe(true);
    expect(t.doc.active).toBe(el(t, "jump_btn"));
    comp(t, "jump_btn").hidden = true;
    t.advance();
    expect(t.a11y.focus(t.scene.find("jump_btn")!)).toBe(false);
  });
});

describe("the set of nodes", () => {
  it("a node that appears later (a spawned prefab) is mirrored in scene order, and removed when it is destroyed", () => {
    const t = loadA11y();
    t.advance(2);
    const extra = t.scene.createNode("rect", "late_btn", t.scene.root);
    extra.width = 4;
    extra.height = 4;
    const c = extra.addComponent(Accessible)!;
    c.role = "button";
    c.label = "Late";
    t.advance(3);
    const names = mirrored(t).map((k) => k.textContent ?? k.attr("aria-label"));
    expect(names[names.length - 1]).toBe("Late");
    extra.destroy();
    t.advance(3);
    expect(mirrored(t).map((k) => k.textContent ?? k.attr("aria-label"))).not.toContain("Late");
  });

  it("dispose removes the container and every listener", () => {
    const t = loadA11y();
    t.advance(2);
    const b = el(t, "jump_btn");
    expect([...b.listeners.values()].flat().length).toBeGreaterThan(0);
    t.a11y.dispose();
    expect(t.a11y.mirror.container.hidden).toBe(false);
    expect((t.parent as FakeElement).children).toEqual([t.canvas]);
    expect([...b.listeners.values()].flat().length).toBe(0);
  });
});
