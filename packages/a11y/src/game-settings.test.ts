/** Hold-to-toggle, remap capture and pause on blur (R4.1 to R4.3). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { InputState, type EventTargetLike, type InputEventLike } from "@griddle/core";
import { holdToToggleTarget } from "./hold-toggle";
import { PauseOnBlur, type PauseHost } from "./pause";
import { captureBinding } from "./remap";
import { A11ySettings } from "./settings";
import { FakePage } from "./test-support";

class FakeTarget implements EventTargetLike {
  readonly handlers = new Map<string, ((e: InputEventLike) => void)[]>();
  addEventListener(type: string, fn: (e: InputEventLike) => void): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: (e: InputEventLike) => void): void {
    this.handlers.set(
      type,
      (this.handlers.get(type) ?? []).filter((f) => f !== fn),
    );
  }
  fire(type: string, init: Partial<InputEventLike> & { repeat?: boolean } = {}): void {
    for (const fn of this.handlers.get(type) ?? []) fn({ type, ...init });
  }
  get count(): number {
    return [...this.handlers.values()].reduce((n, l) => n + l.length, 0);
  }
}

const settings = (): A11ySettings => new A11ySettings({ gameId: "t", storage: null });

describe("hold-to-toggle (R4.2)", () => {
  function rig(on: boolean): { input: InputState; target: FakeTarget; s: A11ySettings; down(code: string, repeat?: boolean): void; up(code: string): void; axis(): number } {
    const s = settings();
    s.holdToToggle = on;
    const target = new FakeTarget();
    const input = new InputState();
    input.attach(holdToToggleTarget(target, s));
    return {
      input,
      target,
      s,
      down: (code, repeat = false) => target.fire("keydown", { code, repeat }),
      up: (code) => target.fire("keyup", { code }),
      axis: () => (input.sample(), input.axis("x")),
    };
  }

  it("with the setting off, keys behave as always", () => {
    const r = rig(false);
    r.down("ArrowRight");
    expect(r.axis()).toBe(1);
    r.up("ArrowRight");
    expect(r.axis()).toBe(0);
  });

  it("with it on, one press holds, the next lets go, and key-up and key repeat do nothing", () => {
    const r = rig(true);
    r.down("ArrowRight");
    r.up("ArrowRight");
    expect(r.axis()).toBe(1);
    r.down("ArrowRight", true);
    r.down("ArrowRight", true);
    expect(r.axis()).toBe(1);
    r.down("ArrowRight");
    r.up("ArrowRight");
    expect(r.axis()).toBe(0);
  });

  it("pressing the other direction lets go of the first, so the player is never pushing both ways", () => {
    const r = rig(true);
    r.down("ArrowRight");
    r.down("ArrowLeft");
    expect(r.axis()).toBe(-1);
    r.down("KeyD");
    expect(r.axis()).toBe(1);
  });

  it("other keys are left alone unless their action is in toggleActions", () => {
    const r = rig(true);
    r.down("KeyZ");
    r.up("KeyZ");
    r.input.sample();
    expect(r.input.held("action")).toBe(false);
    r.s.toggleActions = ["action"];
    r.down("KeyZ");
    r.up("KeyZ");
    r.input.sample();
    expect(r.input.held("action")).toBe(true);
    r.down("KeyZ");
    r.input.sample();
    expect(r.input.held("action")).toBe(false);
  });

  it("turning the setting off lets go of everything that is latched, and blur clears the latches", () => {
    const r = rig(true);
    r.down("ArrowRight");
    expect(r.axis()).toBe(1);
    r.s.holdToToggle = false;
    expect(r.axis()).toBe(0);
    r.s.holdToToggle = true;
    r.down("ArrowLeft");
    r.target.fire("blur");
    r.down("ArrowLeft");
    expect(r.axis()).toBe(-1);
  });

  it("removing a listener removes the wrapped one, and dispose stops following the settings", () => {
    const s = settings();
    const target = new FakeTarget();
    const wrapped = holdToToggleTarget(target, s);
    const fn = (): void => undefined;
    wrapped.addEventListener("keydown", fn);
    expect(target.count).toBe(1);
    wrapped.removeEventListener("keydown", fn);
    expect(target.count).toBe(0);
    wrapped.removeEventListener("keydown", fn);
    wrapped.dispose();
  });

  it("one listener serving two event types is removed from both (`InputState.attach` uses one for pointerup and pointercancel)", () => {
    const s = settings();
    const target = new FakeTarget();
    const wrapped = holdToToggleTarget(target, s);
    const fn = (): void => undefined;
    wrapped.addEventListener("pointerup", fn);
    wrapped.addEventListener("pointercancel", fn);
    expect(target.count).toBe(2);
    wrapped.removeEventListener("pointerup", fn);
    wrapped.removeEventListener("pointercancel", fn);
    expect(target.count).toBe(0);
    const input = new InputState();
    const detach = input.attach(holdToToggleTarget(target, s));
    expect(target.count).toBeGreaterThan(0);
    detach();
    expect(target.count).toBe(0);
  });

  it("property: a latched axis is always one direction: the side of the keys that are latched", () => {
    const key = fc.constantFrom("ArrowLeft", "ArrowRight", "KeyA", "KeyD", "Space");
    fc.assert(
      fc.property(fc.array(fc.tuple(key, fc.boolean()), { maxLength: 40 }), (presses) => {
        const r = rig(true);
        const dirs = new Map<string, number>([["ArrowLeft", -1], ["KeyA", -1], ["ArrowRight", 1], ["KeyD", 1]]);
        const latched = new Set<string>();
        for (const [code, release] of presses) {
          r.down(code);
          if (release) r.up(code);
          const d = dirs.get(code);
          if (d === undefined) continue;
          if (latched.has(code)) latched.delete(code);
          else {
            for (const k of [...latched]) if (dirs.get(k) !== d) latched.delete(k);
            latched.add(code);
          }
          const side = [...latched].map((k) => dirs.get(k)!)[0] ?? 0;
          expect(r.axis()).toBe(side);
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("remap capture (R4.1)", () => {
  function timers(): { timers: { setInterval(fn: () => void): unknown; clearInterval(h: unknown): void }; tick(): void; cleared: boolean } {
    let fn: (() => void) | null = null;
    const t = {
      cleared: false,
      timers: {
        setInterval: (f: () => void) => {
          fn = f;
          return 1;
        },
        clearInterval: () => {
          t.cleared = true;
          fn = null;
        },
      },
      tick: () => fn?.(),
    };
    return t;
  }

  it("the next key becomes the binding", async () => {
    const target = new FakeTarget();
    const c = captureBinding(target);
    target.fire("keydown", { code: "KeyX", repeat: true });
    target.fire("keydown", { code: "KeyX" });
    expect(await c.result).toEqual({ keys: ["KeyX"] });
    expect(target.count).toBe(0);
    target.fire("keydown", { code: "KeyY" });
  });

  it("Escape and cancel() give null; a key without a code falls back to its name", async () => {
    const a = new FakeTarget();
    const ca = captureBinding(a);
    a.fire("keydown", { code: "Escape" });
    expect(await ca.result).toBeNull();
    const b = new FakeTarget();
    const cb = captureBinding(b);
    cb.cancel();
    cb.cancel();
    expect(await cb.result).toBeNull();
    expect(b.count).toBe(0);
    const c = new FakeTarget();
    const cc = captureBinding(c);
    c.fire("keydown", { key: "q" });
    expect(await cc.result).toEqual({ keys: ["q"] });
  });

  it("a gamepad button becomes the binding, but a button that was already down must be let go first", async () => {
    const target = new FakeTarget();
    const tm = timers();
    let down = [true, false, false, false];
    const capture = captureBinding(target, { pollPad: () => [{ axes: [], buttons: down.map((pressed) => ({ pressed })) }], timers: tm.timers });
    tm.tick();
    expect(tm.cleared).toBe(false);
    down = [false, false, false, false];
    tm.tick();
    down = [true, false, false, false];
    tm.tick();
    expect(tm.cleared).toBe(true);
    expect(await capture.result).toEqual({ buttons: [0] });
  });

  it("a key press stops the gamepad polling", async () => {
    const target = new FakeTarget();
    const tm = timers();
    const capture = captureBinding(target, { pollPad: () => [], timers: tm.timers });
    target.fire("keydown", { code: "KeyB" });
    expect(await capture.result).toEqual({ keys: ["KeyB"] });
    expect(tm.cleared).toBe(true);
  });
});

describe("pause on blur (R4.3)", () => {
  function rig(pauseOnBlur = true): { page: FakePage; host: PauseHost & { calls: string[]; paused: boolean }; s: A11ySettings; watcher: PauseOnBlur; said: string[] } {
    const page = new FakePage();
    const s = settings();
    s.pauseOnBlur = pauseOnBlur;
    const said: string[] = [];
    const host = {
      paused: false,
      calls: [] as string[],
      pause() {
        this.paused = true;
        this.calls.push("pause");
      },
      resume() {
        this.paused = false;
        this.calls.push("resume");
      },
    };
    return { page, host, s, said, watcher: new PauseOnBlur(page, s, host, (t) => said.push(t)) };
  }

  it("pauses on blur and resumes on focus, and says so", () => {
    const r = rig();
    r.page.fire("window", "blur");
    expect(r.host.paused).toBe(true);
    expect(r.watcher.autoPaused).toBe(true);
    r.page.fire("window", "focus");
    expect(r.host.paused).toBe(false);
    expect(r.said).toEqual(["Paused", "Resumed"]);
  });

  it("pauses when the page is hidden and resumes when it is shown", () => {
    const r = rig();
    r.page.hidden = true;
    r.page.fire("document", "visibilitychange");
    expect(r.host.paused).toBe(true);
    r.page.hidden = false;
    r.page.fire("document", "visibilitychange");
    expect(r.host.paused).toBe(false);
  });

  it("a focus event while the page is still hidden does not resume", () => {
    const r = rig();
    r.page.hidden = true;
    r.page.fire("document", "visibilitychange");
    r.page.fire("window", "focus");
    expect(r.host.paused).toBe(true);
  });

  it("a player who paused on purpose stays paused", () => {
    const r = rig();
    r.host.pause();
    r.page.fire("window", "blur");
    r.page.fire("window", "focus");
    expect(r.host.paused).toBe(true);
    expect(r.host.calls).toEqual(["pause"]);
  });

  it("the opt-out: with pauseOnBlur off nothing is paused, and turning it off while auto-paused resumes", () => {
    const off = rig(false);
    off.page.fire("window", "blur");
    expect(off.host.paused).toBe(false);
    const r = rig();
    r.page.fire("window", "blur");
    r.s.pauseOnBlur = false;
    expect(r.host.paused).toBe(false);
    expect(r.watcher.autoPaused).toBe(false);
  });

  it("repeated blurs pause once; dispose removes every listener", () => {
    const r = rig();
    r.page.fire("window", "blur");
    r.page.fire("window", "blur");
    expect(r.host.calls).toEqual(["pause"]);
    r.watcher.dispose();
    expect(r.page.listenerCount()).toBe(0);
  });
});
