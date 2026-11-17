import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FixedStepper, GameLoop, type LoopHost, type VisibilityHost } from "./index";

describe("FixedStepper (R6.1)", () => {
  it("runs one step per 1/60 s", () => {
    const s = new FixedStepper();
    expect(s.advance(1 / 60)).toBe(1);
    expect(s.advance(1 / 30)).toBe(2);
    expect(s.advance(1 / 120)).toBe(0);
    expect(s.advance(1 / 120)).toBe(1);
  });

  it("never runs more than 5 catch-up steps and drops the backlog", () => {
    const s = new FixedStepper();
    expect(s.advance(0.2)).toBe(5);
    expect(s.accumulator).toBeLessThan(s.step);
    expect(s.advance(0)).toBe(0);
  });

  it("clamps dt after a tab switch", () => {
    const s = new FixedStepper();
    expect(s.clamp(30)).toBe(s.maxFrame);
    expect(s.clamp(-1)).toBe(0);
    expect(s.clamp(Number.NaN)).toBe(0);
    expect(s.advance(60)).toBe(5);
  });

  it("property: steps are within 0..5, the accumulator stays below one step, and no time is invented", () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -1, max: 100, noNaN: true }), { maxLength: 200 }), (dts) => {
        const s = new FixedStepper();
        let fed = 0;
        let ran = 0;
        for (const dt of dts) {
          const steps = s.advance(dt);
          expect(steps).toBeGreaterThanOrEqual(0);
          expect(steps).toBeLessThanOrEqual(5);
          expect(s.accumulator).toBeGreaterThanOrEqual(0);
          expect(s.accumulator).toBeLessThan(s.step + 1e-9);
          fed += s.clamp(dt);
          ran += steps * s.step;
        }
        // Simulated time never exceeds the (clamped) real time.
        expect(ran).toBeLessThanOrEqual(fed + 1e-9);
      }),
      { numRuns: 300 },
    );
  });

  it("property: steady frames conserve time exactly (no drops below the cap)", () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0, max: 0.08, noNaN: true }), { maxLength: 300 }), (dts) => {
        const s = new FixedStepper();
        let fed = 0;
        let ran = 0;
        for (const dt of dts) {
          ran += s.advance(dt) * s.step;
          fed += dt;
        }
        expect(ran + s.accumulator).toBeCloseTo(fed, 6);
      }),
      { numRuns: 200 },
    );
  });
});

class FakeHost implements LoopHost {
  clock = 0;
  next = 1;
  pending = new Map<number, (t: number) => void>();
  now() {
    return this.clock;
  }
  request(cb: (t: number) => void) {
    const h = this.next++;
    this.pending.set(h, cb);
    return h;
  }
  cancel(h: number) {
    this.pending.delete(h);
  }
  /** Runs the pending frame callback at `at` ms. */
  frame(at: number) {
    this.clock = at;
    const [h, cb] = [...this.pending.entries()][0] ?? [];
    if (h === undefined || cb === undefined) return false;
    this.pending.delete(h);
    cb(at);
    return true;
  }
}

class FakeVisibility implements VisibilityHost {
  hidden = false;
  listeners = new Set<() => void>();
  subscribe(cb: () => void) {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }
  set(hidden: boolean) {
    this.hidden = hidden;
    for (const l of this.listeners) l();
  }
}

describe("GameLoop", () => {
  it("advances then renders each frame with the time since the last one", () => {
    const host = new FakeHost();
    const calls: string[] = [];
    const loop = new GameLoop({ advance: (dt) => calls.push(`advance ${dt.toFixed(3)}`), render: () => calls.push("render") }, host, null);
    loop.start();
    host.frame(16);
    host.frame(48);
    expect(calls).toEqual(["advance 0.016", "render", "advance 0.032", "render"]);
    loop.stop();
    expect(host.pending.size).toBe(0);
    expect(loop.running).toBe(false);
  });

  it("pauses while hidden and resumes without a giant dt (R6.1, quality bar: visibilitychange)", () => {
    const host = new FakeHost();
    const vis = new FakeVisibility();
    const dts: number[] = [];
    const loop = new GameLoop({ advance: (dt) => dts.push(dt) }, host, vis);
    loop.start();
    host.frame(16);
    vis.set(true);
    expect(host.pending.size).toBe(0);
    expect(loop.ticking).toBe(false);
    host.clock = 60_000;
    vis.set(false);
    expect(loop.ticking).toBe(true);
    host.frame(60_016);
    expect(dts).toEqual([0.016, 0.016]);
    loop.stop();
    expect(vis.listeners.size).toBe(0);
  });

  it("does not start while the page is hidden, and starts when it shows", () => {
    const host = new FakeHost();
    const vis = new FakeVisibility();
    vis.hidden = true;
    const loop = new GameLoop({ advance: () => undefined }, host, vis);
    loop.start();
    expect(host.pending.size).toBe(0);
    vis.set(false);
    expect(host.pending.size).toBe(1);
    loop.start(); // idempotent
    expect(vis.listeners.size).toBe(1);
  });

  it("start twice does not schedule twice", () => {
    const host = new FakeHost();
    const loop = new GameLoop({ advance: () => undefined }, host, null);
    loop.start();
    loop.start();
    expect(host.pending.size).toBe(1);
  });
});
