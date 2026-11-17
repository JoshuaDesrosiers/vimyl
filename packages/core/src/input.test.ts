import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { InputState, input, setActiveInput, type InputEventLike } from "./index";

describe("InputState actions and axes", () => {
  it("pressed is true for exactly one frame, held while down, released for one frame", () => {
    const s = new InputState();
    s.sample();
    expect([s.pressed("jump"), s.held("jump"), s.released("jump")]).toEqual([false, false, false]);
    s.keyDown("Space");
    s.sample();
    expect([s.pressed("jump"), s.held("jump")]).toEqual([true, true]);
    s.sample();
    expect([s.pressed("jump"), s.held("jump")]).toEqual([false, true]);
    s.keyUp("Space");
    s.sample();
    expect([s.held("jump"), s.released("jump")]).toEqual([false, true]);
    s.sample();
    expect(s.released("jump")).toBe(false);
  });

  it("any bound key, pad button or pointer button triggers an action", () => {
    const s = new InputState();
    s.keyDown("KeyW");
    s.sample();
    expect(s.held("jump")).toBe(true);
    s.keyUp("KeyW");
    s.setPad([], [true]);
    s.sample();
    expect(s.held("jump")).toBe(true);
    s.setPad([], []);
    s.pointerButton(0, true);
    s.sample();
    expect(s.held("primary")).toBe(true);
    expect(s.held("jump")).toBe(false);
    expect(s.pointer.down).toBe(true);
  });

  it("axes combine keyboard, d-pad and stick, with a dead zone", () => {
    const s = new InputState();
    s.keyDown("ArrowRight");
    s.sample();
    expect(s.axis("x")).toBe(1);
    s.keyDown("ArrowLeft");
    s.sample();
    expect(s.axis("x")).toBe(0);
    s.keyUp("ArrowLeft");
    s.keyUp("ArrowRight");
    s.setPad([0.1, -0.15], []);
    s.sample();
    expect([s.axis("x"), s.axis("y")]).toEqual([0, 0]);
    s.setPad([-0.6, 0.9], []);
    s.sample();
    expect(s.axis("x")).toBeCloseTo(-0.6, 5);
    expect(s.axis("y")).toBeCloseTo(0.9, 5);
    s.setPad([0, 0], Object.assign([], { 15: true }));
    s.sample();
    expect(s.axis("x")).toBe(1);
  });

  it("supports gamepad button objects like the browser's", () => {
    const s = new InputState();
    s.setPad([0, 0], [{ pressed: true }, { pressed: false }]);
    s.sample();
    expect(s.held("jump")).toBe(true);
  });

  it("actions are remappable", () => {
    const s = new InputState();
    s.bind("jump", { keys: ["KeyX"] });
    s.keyDown("Space");
    s.sample();
    expect(s.held("jump")).toBe(false);
    s.keyDown("KeyX");
    s.sample();
    expect(s.held("jump")).toBe(true);
    s.bind("dash", { keys: ["ShiftLeft"] });
    expect(s.actionNames()).toContain("dash");
    s.bindAxis("x", { neg: ["KeyJ"], pos: ["KeyL"], stick: 0, dpad: [14, 15] });
    s.keyDown("KeyL");
    s.sample();
    expect(s.axis("x")).toBe(1);
    expect(s.pressed("unknown")).toBe(false);
  });

  it("releaseAll clears everything, as on window blur", () => {
    const s = new InputState();
    s.keyDown("Space");
    s.pointerButton(0, true);
    s.setPad([1, 1], [true]);
    s.releaseAll();
    s.sample();
    expect([s.held("jump"), s.held("primary"), s.axis("x"), s.axis("y")]).toEqual([false, false, 0, 0]);
  });

  it("property: every press yields exactly one pressed frame and one released frame", () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { maxLength: 100 }), (downs) => {
        const s = new InputState();
        let pressed = 0;
        let released = 0;
        let transitions = 0;
        let prev = false;
        for (const d of downs) {
          if (d) s.keyDown("Space");
          else s.keyUp("Space");
          s.sample();
          if (s.pressed("jump")) pressed++;
          if (s.released("jump")) released++;
          if (d !== prev) transitions++;
          prev = d;
          expect(s.held("jump")).toBe(d);
        }
        expect(pressed + released).toBe(transitions);
        expect(Math.abs(pressed - released)).toBeLessThanOrEqual(1);
      }),
    );
  });
});

describe("DOM adapter", () => {
  class FakeTarget {
    handlers = new Map<string, Set<(e: InputEventLike) => void>>();
    addEventListener(type: string, fn: (e: InputEventLike) => void) {
      if (!this.handlers.has(type)) this.handlers.set(type, new Set());
      this.handlers.get(type)!.add(fn);
    }
    removeEventListener(type: string, fn: (e: InputEventLike) => void) {
      this.handlers.get(type)?.delete(fn);
    }
    fire(e: InputEventLike) {
      for (const fn of this.handlers.get(e.type) ?? []) fn(e);
    }
    get count() {
      return [...this.handlers.values()].reduce((n, s) => n + s.size, 0);
    }
  }

  it("feeds keyboard, pointer and blur events and detaches cleanly", () => {
    const s = new InputState();
    const target = new FakeTarget();
    const detach = s.attach(target);
    target.fire({ type: "keydown", code: "Space" });
    target.fire({ type: "keydown", code: "", key: "ArrowLeft" }); // falls back to key when code is empty
    target.fire({ type: "pointerdown", button: 0 });
    target.fire({ type: "pointermove", clientX: 12, clientY: 34 });
    s.sample();
    expect(s.held("jump")).toBe(true);
    expect(s.axis("x")).toBe(-1);
    expect(s.pointer).toEqual({ x: 12, y: 34, down: true });
    target.fire({ type: "blur" });
    s.sample();
    expect([s.held("jump"), s.axis("x"), s.pointer.down]).toEqual([false, 0, false]);
    detach();
    expect(target.count).toBe(0);
  });

  it("maps pointer coordinates through the supplied mapper", () => {
    const s = new InputState();
    const target = new FakeTarget();
    s.attach(target, { mapPointer: (x, y, out) => ((out.x = Math.floor(x / 4)), (out.y = Math.floor(y / 4))) });
    target.fire({ type: "pointermove", clientX: 41, clientY: 9 });
    expect(s.pointer).toMatchObject({ x: 10, y: 2 });
  });
});

describe("global input facade", () => {
  it("reads the active state", () => {
    const a = new InputState();
    const b = new InputState();
    a.keyDown("Space");
    a.sample();
    b.sample();
    setActiveInput(a);
    expect(input.pressed("jump")).toBe(true);
    setActiveInput(b);
    expect(input.pressed("jump")).toBe(false);
    expect(input.axis("x")).toBe(0);
    expect(input.held("jump")).toBe(false);
    expect(input.released("jump")).toBe(false);
    expect(input.pointer).toBe(b.pointer);
  });
});
