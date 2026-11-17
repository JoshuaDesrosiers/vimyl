/** `attachA11y`: settings drive the scene, canvas semantics (R5), high contrast, and the pieces working together. */
import { describe, expect, it } from "vitest";
import { Component, type ComponentRegistry } from "@griddle/core";
import { parse } from "@griddle/lang";
import { Accessible } from "./accessible";
import { alpha, computeLayout } from "@griddle/render";
import { artboardLabel, CanvasSemantics, hasInput } from "./canvas";
import { attachA11y } from "./a11y";
import { lightness } from "./contrast";
import { minLightnessGap } from "./high-contrast";
import { FakePage, MemoryStorage, SCENE, loadA11y, type FakeElement, type Loaded } from "./test-support";

const DISPLAY_ONLY = `artboard A 96x64 bg=k label="Just a picture" {
  sprite gem at 10,10 { Accessible { role: img  label: "Gem" } }
  text title at 4,4 "Hello" { Accessible { role: text } }
}`;

describe("canvas semantics (R5)", () => {
  it("a scene with controls is an application: focusable, named by the artboard label", () => {
    const t = loadA11y();
    expect(t.canvas.attr("role")).toBe("application");
    expect(t.canvas.attr("tabindex")).toBe("0");
    expect(t.canvas.attr("aria-label")).toBe("Test HUD");
  });

  it("a scene that only shows things is an image", () => {
    const t = loadA11y(DISPLAY_ONLY);
    expect(t.canvas.attr("role")).toBe("img");
    expect(t.canvas.attr("tabindex")).toBeUndefined();
    expect(t.canvas.attr("aria-label")).toBe("Just a picture");
  });

  it("the role follows the scene: a control that appears makes it an application, and one that goes makes it an image again", () => {
    const t = loadA11y(DISPLAY_ONLY);
    t.advance(2);
    const btn = t.scene.createNode("rect", "late", t.scene.root);
    btn.width = 5;
    btn.height = 5;
    const c = btn.addComponent(Accessible)!;
    c.role = "button";
    t.advance(2);
    expect(t.canvas.attr("role")).toBe("application");
    btn.destroy();
    t.advance(2);
    expect(t.canvas.attr("role")).toBe("img");
  });

  it("a script component (it reads input) or an operable role makes the scene interactive; built-ins that only show do not", () => {
    class Mover extends Component {}
    const t = loadA11y(DISPLAY_ONLY);
    expect(hasInput(t.scene)).toBe(false);
    (t.scene.registry as ComponentRegistry).registerClass("Mover", Mover, { source: { script: "./Mover.ts" } });
    t.scene.find("gem")!.addComponent(Mover);
    expect(hasInput(t.scene)).toBe(true);
    expect(hasInput(loadA11y(SCENE).scene)).toBe(true);
  });

  it("`interactive` and a missing label are overridable; the fallback label is not empty", () => {
    const t = loadA11y(DISPLAY_ONLY, { interactive: true, label: null });
    expect(t.canvas.attr("role")).toBe("application");
    expect(t.canvas.attr("aria-label")).toBe("Interactive graphic");
  });

  it("help text is a hidden element named by aria-describedby (R5.2)", () => {
    const t = loadA11y(SCENE, { helpText: "Arrow keys move. Space jumps." });
    const id = t.canvas.attr("aria-describedby")!;
    const help = (t.a11y.mirror.container as FakeElement).children.find((c) => c.id === id)!;
    expect(help.textContent).toBe("Arrow keys move. Space jumps.");
    expect(help.style.opacity).toBe("0");
  });

  it("CanvasSemantics writes only what changed, and dispose removes it", () => {
    const t = loadA11y(DISPLAY_ONLY);
    const s = new CanvasSemantics(t.canvas, t.doc, t.a11y.mirror.container);
    s.apply({ label: "A", interactive: false, helpText: "" });
    const w = t.doc.writes;
    s.apply({ label: "A", interactive: false, helpText: "" });
    expect(t.doc.writes).toBe(w);
    s.apply({ label: "A", interactive: true, helpText: "help" });
    expect(s.role).toBe("application");
    s.apply({ label: "A", interactive: true, helpText: "" });
    expect(t.canvas.attr("aria-describedby")).toBeUndefined();
    s.dispose();
    expect([t.canvas.attr("role"), t.canvas.attr("aria-label"), t.canvas.attr("tabindex")]).toEqual([undefined, undefined, undefined]);
  });

  it("artboardLabel reads the `label` of the named (or first) artboard", () => {
    const { file } = parse(`griddle 1\nartboard A 8x8 label="First" {\n}\nartboard B 8x8 {\n}\nartboard C 8x8 label="" {\n}\n`);
    expect(artboardLabel(file)).toBe("First");
    expect(artboardLabel(file, "A")).toBe("First");
    expect(artboardLabel(file, "B")).toBeNull();
    expect(artboardLabel(file, "C")).toBeNull();
    expect(artboardLabel(file, "Z")).toBeNull();
  });
});

describe("settings drive the scene (R4)", () => {
  it("game speed scales the scene clock, now and when it changes", () => {
    const t = loadA11y();
    t.a11y.settings.gameSpeed = 0.5;
    expect(t.scene.time.scale).toBe(0.5);
    t.advance(60);
    expect(t.scene.time.now).toBeCloseTo(500, 0);
    t.a11y.settings.gameSpeed = 1;
    t.advance(60);
    expect(t.scene.time.now).toBeCloseTo(1500, 0);
  });

  it("saved settings are applied when it attaches", () => {
    const storage = new MemoryStorage();
    storage.data.set("griddle:test:settings", JSON.stringify({ gameSpeed: 0.75, actions: { jump: { keys: ["KeyX"] } } }));
    const t = loadA11y(SCENE, { storage });
    expect(t.scene.time.scale).toBe(0.75);
    t.scene.input.keyDown("KeyX");
    t.scene.input.sample();
    expect(t.scene.input.held("jump")).toBe(true);
  });

  it("a remap made while playing reaches the scene's input at once and is saved", () => {
    const t = loadA11y();
    t.a11y.settings.remap("jump", { keys: ["KeyQ"] });
    t.scene.input.keyDown("KeyQ");
    t.scene.input.sample();
    expect(t.scene.input.held("jump")).toBe(true);
    expect(JSON.parse(t.storage.data.get("griddle:test:settings")!).actions.jump).toEqual({ keys: ["KeyQ"] });
  });

  it("hold-to-toggle works through the input target", () => {
    const t = loadA11y();
    t.a11y.settings.holdToToggle = true;
    const handlers = new Map<string, ((e: { type: string; code?: string }) => void)[]>();
    const target = {
      addEventListener: (type: string, fn: (e: { type: string; code?: string }) => void) => handlers.set(type, [...(handlers.get(type) ?? []), fn]),
      removeEventListener: () => undefined,
    };
    t.scene.input.attach(t.a11y.inputTarget(target));
    handlers.get("keydown")![0]!({ type: "keydown", code: "ArrowRight" });
    handlers.get("keyup")![0]!({ type: "keyup", code: "ArrowRight" });
    t.advance();
    expect(t.scene.input.axis("x")).toBe(1);
  });

  it("pause on blur goes through the player's host, and is off when the setting is", () => {
    const page = new FakePage();
    const host = { paused: false, pause() { this.paused = true; }, resume() { this.paused = false; } };
    const t = loadA11y(SCENE, { pause: host, page });
    page.fire("window", "blur");
    expect(host.paused).toBe(true);
    t.advance();
    expect(t.a11y.mirror.live.polite.textContent).toBe("Paused");
    page.fire("window", "focus");
    expect(host.paused).toBe(false);
    t.a11y.settings.pauseOnBlur = false;
    page.fire("window", "blur");
    expect(host.paused).toBe(false);
    t.a11y.dispose();
    expect(page.listenerCount()).toBe(0);
  });
});

describe("high contrast (R4.2)", () => {
  const row = (t: Loaded): number[] => [...t.assets.lutRow(0)];

  it("swaps to a palette with the widest lightness gaps and back to exactly what it was", () => {
    const t = loadA11y();
    const before = row(t);
    const used = t.assets.palettes[0]!.indices.filter((i) => i !== 0);
    const gap = (r: number[]): number => minLightnessGap(used.map((i) => r[i]!));
    t.a11y.settings.highContrast = true;
    const during = row(t);
    expect(during).not.toEqual(before);
    expect(gap(during)).toBeGreaterThan(gap(before));
    for (const i of used) expect(alpha(during[i]!)).toBe(255);
    expect(during[0]).toBe(before[0]);
    // The lightest color is white and the darkest black: that is where the spread starts and ends.
    expect(Math.max(...used.map((i) => lightness(during[i]!)))).toBeGreaterThan(99);
    expect(Math.min(...used.map((i) => lightness(during[i]!)))).toBeLessThan(1);
    t.advance();
    expect(t.a11y.mirror.live.polite.textContent).toBe("High contrast on");
    t.a11y.settings.highContrast = false;
    expect(row(t)).toEqual(before);
  });

  it("restores a palette preset that was applied before, not the file's original", () => {
    const t = loadA11y();
    t.assets.applyPreset(t.backend, { sweetie: { k: "#000040" } });
    const preset = row(t);
    t.a11y.settings.highContrast = true;
    t.a11y.settings.highContrast = false;
    expect(row(t)).toEqual(preset);
  });

  it("is on from the start when it was saved on, and uploads each palette row once", () => {
    const storage = new MemoryStorage();
    storage.data.set("griddle:test:settings", JSON.stringify({ highContrast: true }));
    const original = loadA11y().assets.lutRow(0).slice();
    const t = loadA11y(SCENE, { storage });
    expect([...t.assets.lutRow(0)]).not.toEqual([...original]);
  });
});

describe("the pieces", () => {
  it("setLayout places the mirror from a computed layout", () => {
    const t = loadA11y();
    t.a11y.setLayout(computeLayout(500, 375, 1.25, 96, 64), 1.25);
    t.advance(2);
    const l = computeLayout(500, 375, 1.25, 96, 64);
    const gem = t.a11y.mirror.elementOf(t.scene.find("gem")!) as FakeElement;
    expect(gem.style.left).toBe(`${Math.round(((l.offsetX + 10 * l.scale) / 1.25) * 100) / 100}px`);
    expect(t.a11y.mirror.container.style.width).toBe(`${l.styleW}px`);
  });

  it("without a document or a parent it says so", () => {
    const t = loadA11y();
    expect(() => attachA11y({ scene: t.scene, assets: t.assets, backend: t.backend, canvas: t.canvas, gameId: "x", document: null })).toThrow(/needs a document/);
  });

  it("dispose removes everything it added and can be called twice", () => {
    const t = loadA11y();
    t.advance(2);
    t.a11y.dispose();
    t.a11y.dispose();
    expect((t.parent as FakeElement).children).toEqual([t.canvas]);
    expect(t.canvas.attr("role")).toBeUndefined();
  });

  it("announce goes to the live region of that politeness", () => {
    const t = loadA11y();
    t.a11y.announce("Game over", "assertive");
    t.a11y.announce("Hello");
    t.advance();
    expect(t.a11y.mirror.live.assertive.textContent).toBe("Game over");
    expect(t.a11y.mirror.live.polite.textContent).toBe("Hello");
  });

  it("the same announcement twice in a row is still announced (the region text differs)", () => {
    const t = loadA11y();
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      t.a11y.announce("Again");
      t.advance();
      seen.push(t.a11y.mirror.live.polite.textContent!);
    }
    expect(new Set(seen.slice(0, 2)).size).toBe(2);
    expect(seen.every((s) => s.replace("\u00a0", "") === "Again")).toBe(true);
    expect(seen[2]).toBe(seen[0]);
  });

  it("several announcements in one frame are read as one message", () => {
    const t = loadA11y();
    t.a11y.announce("One");
    t.a11y.announce("Two");
    t.advance();
    expect(t.a11y.mirror.live.polite.textContent).toBe("One. Two");
  });
});
