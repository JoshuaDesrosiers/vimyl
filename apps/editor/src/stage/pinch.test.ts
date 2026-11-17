// @vitest-environment happy-dom
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { WHEEL_STEP_PX, WheelSteps, attachStageGestures, touchChunk, type GestureTarget } from "./pinch";
import { GestureZoom, PinchTracker } from "./pinch-touch";
import { MAX_ZOOM, MIN_ZOOM, cssToArtExact, type View } from "./viewport";

/** A view model that records what the gestures set. */
function fakeTarget(view: View): GestureTarget & { current: View; sets: number } {
  const t = {
    current: view,
    sets: 0,
    view: { peek: () => t.current },
    setView(zoom: number, panX: number, panY: number): void {
      t.current = { ...t.current, zoom, panX, panY };
      t.sets++;
    },
  };
  return t;
}
const V0: View = { zoom: 4, panX: 100, panY: 60, dpr: 1 };

describe("PinchTracker: two fingers zoom in whole steps around the pinch and pan with the drag", () => {
  it("one finger is not a pinch; the second one starts it and ends the first finger's drag", () => {
    const t = fakeTarget(V0);
    const started = vi.fn();
    const p = new PinchTracker(t, started);
    expect(p.down(1, { x: 100, y: 100 })).toBe(false);
    expect(p.move(1, { x: 110, y: 100 })).toBe(false);
    expect(started).not.toHaveBeenCalled();
    expect(p.down(2, { x: 200, y: 100 })).toBe(true);
    expect(started).toHaveBeenCalledTimes(1);
    expect(p.active).toBe(true);
    expect(t.sets).toBe(0);
  });

  it("spreading the fingers to twice the distance doubles the zoom around the start center; the point under it stays put", () => {
    const t = fakeTarget(V0);
    const p = new PinchTracker(t, () => undefined);
    p.down(1, { x: 150, y: 100 });
    p.down(2, { x: 250, y: 100 });
    const before = cssToArtExact(V0, 200, 100);
    expect(p.move(2, { x: 350, y: 100 })).toBe(true); // distance 100 -> 200, center moved to 250
    expect(t.current.zoom).toBe(8);
    // The center moved 50 px right, and the artboard point that was under the start center follows it.
    const after = cssToArtExact(t.current, 250, 100);
    expect(Math.abs(after.x - before.x)).toBeLessThan(0.51);
    expect(Math.abs(after.y - before.y)).toBeLessThan(0.51);
  });

  it("moving both fingers together pans without changing the zoom", () => {
    const t = fakeTarget(V0);
    const p = new PinchTracker(t, () => undefined);
    p.down(1, { x: 100, y: 100 });
    p.down(2, { x: 160, y: 100 });
    p.move(1, { x: 120, y: 90 });
    p.move(2, { x: 180, y: 90 });
    expect(t.current).toEqual({ zoom: 4, panX: 120, panY: 50, dpr: 1 });
  });

  it("the zoom is a whole number inside the limits for any pinch (property)", () => {
    fc.assert(
      fc.property(fc.double({ min: 1, max: 400, noNaN: true }), fc.double({ min: 1, max: 400, noNaN: true }), fc.integer({ min: 1, max: 48 }), (d0, d1, z) => {
        const t = fakeTarget({ ...V0, zoom: z });
        const p = new PinchTracker(t, () => undefined);
        p.down(1, { x: 100, y: 100 });
        p.down(2, { x: 100 + d0, y: 100 });
        p.move(2, { x: 100 + d1, y: 100 });
        expect(Number.isInteger(t.current.zoom)).toBe(true);
        expect(t.current.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
        expect(t.current.zoom).toBeLessThanOrEqual(MAX_ZOOM);
        expect(Number.isInteger(t.current.panX) && Number.isInteger(t.current.panY)).toBe(true);
      }),
    );
  });

  it("a finger lifted ends the pinch, and the finger left stays quiet until all are up (no drag starts from the end of a pinch)", () => {
    const t = fakeTarget(V0);
    const p = new PinchTracker(t, () => undefined);
    p.down(1, { x: 100, y: 100 });
    p.down(2, { x: 200, y: 100 });
    expect(p.up(2)).toBe(true);
    expect(p.active).toBe(false);
    expect(p.owning).toBe(true);
    const sets = t.sets;
    expect(p.move(1, { x: 300, y: 300 })).toBe(true); // swallowed
    expect(t.sets).toBe(sets);
    expect(p.up(1)).toBe(true);
    expect(p.owning).toBe(false);
    // The next touch is a normal one again.
    expect(p.down(3, { x: 10, y: 10 })).toBe(false);
    expect(p.up(3)).toBe(false);
  });

  it("a third finger changes nothing", () => {
    const t = fakeTarget(V0);
    const p = new PinchTracker(t, () => undefined);
    p.down(1, { x: 100, y: 100 });
    p.down(2, { x: 200, y: 100 });
    expect(p.down(3, { x: 50, y: 50 })).toBe(true);
    const sets = t.sets;
    p.move(3, { x: 0, y: 0 });
    expect(t.sets).toBe(sets);
  });
});

describe("WheelSteps", () => {
  it("a wheel notch is one step at once; a pinch's small deltas add up to a step", () => {
    const w = new WheelSteps();
    expect(w.add(-100, 0)).toBe(1);
    expect(w.add(100, 0)).toBe(-1);
    expect(w.add(-3, 1)).toBe(1); // 3 lines
    let steps = 0;
    for (let i = 0; i < 100; i++) steps += w.add(-2, 0);
    expect(steps).toBe(5); // 200 px / 40
    expect(w.add(0, 0)).toBe(0);
    expect(w.add(Number.NaN, 0)).toBe(0);
  });

  it("turning around forgets the other direction's leftovers (property: never a step against the net movement)", () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -WHEEL_STEP_PX + 1, max: WHEEL_STEP_PX - 1, noNaN: true }), { maxLength: 60 }), (deltas) => {
        const w = new WheelSteps();
        let acc = 0;
        for (const d of deltas) {
          const s = w.add(d, 0);
          if (s !== 0) expect(Math.sign(s)).toBe(-Math.sign(d));
          acc += d;
        }
        void acc;
      }),
    );
  });
});

describe("GestureZoom (Safari)", () => {
  it("zooms by the gesture's scale from where it started", () => {
    const t = fakeTarget(V0);
    const g = new GestureZoom(t);
    g.change(2); // before a start: nothing
    expect(t.sets).toBe(0);
    g.start({ x: 200, y: 100 });
    g.change(2);
    expect(t.current.zoom).toBe(8);
    g.change(0.5);
    expect(t.current.zoom).toBe(2);
    g.change(-1);
    expect(t.current.zoom).toBe(2);
    g.end();
    g.change(3);
    expect(t.current.zoom).toBe(2);
  });
});

describe("attachStageGestures: the browser's own zoom stays out of the stage", () => {
  /** The touch half loads on its own (idle, or at the first touch or gesture); tests ask for it and wait. */
  async function setup(touchReady = true) {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const t = fakeTarget(V0);
    const zoomed: number[] = [];
    const ended = vi.fn();
    const detach = attachStageGestures(el, { target: t, zoomStep: (d) => void zoomed.push(d), endGesture: ended });
    if (touchReady) {
      const g = new Event("gesturestart", { cancelable: true });
      el.dispatchEvent(g);
      await touchChunk.load();
      await new Promise((r) => setTimeout(r, 0));
    }
    return { el, t, zoomed, ended, detach };
  }
  // happy-dom's WheelEvent drops the modifier keys, so the event is a plain one with the wheel fields set, which is all the handler reads.
  const wheel = (el: HTMLElement, init: { deltaY: number; ctrlKey?: boolean; metaKey?: boolean }): Event => {
    const e = new Event("wheel", { bubbles: true, cancelable: true });
    Object.assign(e, { ctrlKey: false, metaKey: false, deltaMode: 0, ...init });
    el.dispatchEvent(e);
    return e;
  };

  it("registers a wheel listener that is not passive (it has to be able to preventDefault)", () => {
    const el = document.createElement("div");
    const spy = vi.spyOn(el, "addEventListener");
    attachStageGestures(el, { target: fakeTarget(V0), zoomStep: () => undefined, endGesture: () => undefined });
    const call = spy.mock.calls.find((c) => c[0] === "wheel")!;
    expect((call[2] as AddEventListenerOptions).passive).toBe(false);
  });

  it("ctrl+wheel and meta+wheel (a trackpad pinch) are cancelled and zoom the stage; a plain wheel is left alone", async () => {
    const { el, zoomed } = await setup();
    expect(wheel(el, { deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(true);
    expect(wheel(el, { deltaY: 100, metaKey: true }).defaultPrevented).toBe(true);
    expect(zoomed).toEqual([1, -1]);
    expect(wheel(el, { deltaY: 100 }).defaultPrevented).toBe(false);
    expect(zoomed).toEqual([1, -1]);
  });

  it("a pinch is cancelled even when it makes no step (small deltas, or the zoom is at its limit)", async () => {
    const { el, zoomed } = await setup();
    expect(wheel(el, { deltaY: -1, ctrlKey: true }).defaultPrevented).toBe(true);
    expect(wheel(el, { deltaY: 0, ctrlKey: true }).defaultPrevented).toBe(true);
    expect(zoomed).toEqual([]);
  });

  it("Safari's gesture events are cancelled and zoom the stage", async () => {
    const { el, t } = await setup();
    const g = (type: string, scale = 1): Event => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { scale, clientX: 200, clientY: 100 });
      el.dispatchEvent(e);
      return e;
    };
    expect(g("gesturestart").defaultPrevented).toBe(true);
    expect(g("gesturechange", 2).defaultPrevented).toBe(true);
    expect(t.current.zoom).toBe(8);
    expect(g("gestureend").defaultPrevented).toBe(true);
  });

  it("two touch pointers pinch the stage and never reach the stage's own handlers; one finger and a mouse do", async () => {
    const { el, t, ended } = await setup();
    const reached: string[] = [];
    el.parentElement!.addEventListener("pointerdown", (e) => reached.push(`down${(e as PointerEvent).pointerId}`));
    el.parentElement!.addEventListener("pointermove", (e) => reached.push(`move${(e as PointerEvent).pointerId}`));
    const ptr = (type: string, id: number, x: number, y: number, pointerType = "touch"): Event => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { pointerId: id, pointerType, clientX: x, clientY: y });
      el.dispatchEvent(e);
      return e;
    };
    ptr("pointerdown", 1, 100, 100);
    ptr("pointermove", 1, 105, 100);
    expect(reached).toEqual(["down1", "move1"]);
    expect(ended).not.toHaveBeenCalled();
    const second = ptr("pointerdown", 2, 200, 100);
    expect(second.defaultPrevented).toBe(true);
    expect(ended).toHaveBeenCalledTimes(1);
    ptr("pointermove", 2, 300, 100);
    expect(reached).toEqual(["down1", "move1"]);
    expect(t.current.zoom).toBeGreaterThan(4);
    ptr("pointerup", 2, 300, 100);
    ptr("pointerup", 1, 105, 100);
    // A mouse is never a touch.
    ptr("pointerdown", 9, 5, 5, "mouse");
    expect(reached.at(-1)).toBe("down9");
  });

  it("a touch that lands before the touch chunk is attached is remembered, and the pinch works once it has loaded", async () => {
    const { el, t, ended } = await setup(false);
    const ptr = (type: string, id: number, x: number, y: number): Event => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { pointerId: id, pointerType: "touch", clientX: x, clientY: y });
      el.dispatchEvent(e);
      return e;
    };
    ptr("pointerdown", 1, 100, 100);
    await touchChunk.load();
    await new Promise((r) => setTimeout(r, 0));
    const second = ptr("pointerdown", 2, 200, 100);
    expect(second.defaultPrevented).toBe(true);
    expect(ended).toHaveBeenCalledTimes(1);
    ptr("pointermove", 2, 300, 100);
    expect(t.current.zoom).toBeGreaterThan(4);
  });

  it("detaching removes every listener", async () => {
    const { el, detach, zoomed } = await setup();
    detach();
    expect(wheel(el, { deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(false);
    expect(zoomed).toEqual([]);
  });
});
