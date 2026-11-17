/** The frame loop: scheduling, visibility, and the frame times it passes on. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FRAME_RATES, FrameLoop, frameSeconds } from "./frame-loop";
import { ManualLoop } from "./test-support";

function rig(hidden = false) {
  const host = new ManualLoop();
  const dts: number[] = [];
  let renders = 0;
  let isHidden = hidden;
  const subs = new Set<() => void>();
  const visibility = {
    get hidden() {
      return isHidden;
    },
    subscribe(cb: () => void) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
  const loop = new FrameLoop({ advance: (dt) => dts.push(dt), render: () => renders++ }, host, visibility);
  return { host, loop, dts, renders: () => renders, subs, setHidden(h: boolean) { isHidden = h; for (const s of [...subs]) s(); } };
}

describe("FrameLoop", () => {
  it("schedules a frame per tick, advances then renders, and stops", () => {
    const r = rig();
    r.loop.start();
    expect(r.loop.running && r.loop.ticking).toBe(true);
    r.host.run(3);
    expect(r.dts).toHaveLength(3);
    expect(r.renders()).toBe(3);
    r.loop.stop();
    expect(r.host.scheduled).toBe(false);
    expect(r.loop.running).toBe(false);
    expect(r.subs.size).toBe(0);
    expect(r.host.frame()).toBe(false);
  });

  it("start is idempotent, and does not start while the page is hidden until it is shown", () => {
    const r = rig(true);
    r.loop.start();
    r.loop.start();
    expect(r.loop.running).toBe(true);
    expect(r.loop.ticking).toBe(false);
    expect(r.subs.size).toBe(1);
    r.setHidden(false);
    expect(r.loop.ticking).toBe(true);
    r.host.run(1);
    expect(r.dts).toHaveLength(1);
  });

  it("hiding the page stops the frames, and showing it restarts the clock: no giant first step", () => {
    const r = rig();
    r.loop.start();
    r.host.run(2);
    r.setHidden(true);
    expect(r.host.scheduled).toBe(false);
    r.host.time += 120_000;
    r.setHidden(false);
    r.host.frame(16.7);
    expect(r.dts[2]).toBe(1 / 60);
  });

  it("passes the exact constant for a display's frame time, within 0.4 ms, and the measured time otherwise", () => {
    const r = rig();
    r.loop.start();
    const ms = [16.6, 16.9, 8.4, 8.2, 6.9, 11.2, 13.4, 33.4, 10, 20, 5];
    for (const m of ms) r.host.frame(m);
    expect(r.dts).toEqual([1 / 60, 1 / 60, 1 / 120, 1 / 120, 1 / 144, 1 / 90, 1 / 75, 1 / 30, 0.01, 0.02, 0.005].map((v, i) => (i < 8 ? v : expect.closeTo(v, 6))));
  });

  it("property: the loop's dt equals frameSeconds(ms), is always near the measured time, and a display's rate is exactly its constant", () => {
    fc.assert(
      fc.property(fc.double({ min: 1, max: 200, noNaN: true }), (ms) => {
        const r = rig();
        r.loop.start();
        r.host.frame(ms);
        const dt = r.dts[0]!;
        expect(dt).toBeCloseTo(frameSeconds(ms), 12);
        expect(Math.abs(dt - ms / 1000)).toBeLessThan(0.0004 + 1e-9);
      }),
      { numRuns: 300 },
    );
    for (const [ms, seconds] of FRAME_RATES) expect(frameSeconds(ms)).toBe(seconds);
  });

  it("the constants are 1 / rate, and no two rates share a window", () => {
    for (const [ms, seconds] of FRAME_RATES) expect(seconds).toBeCloseTo(ms / 1000, 12);
    const sorted = [...FRAME_RATES].map((r) => r[0]).sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]! - sorted[i - 1]!).toBeGreaterThan(0.8);
  });

  it("a stop inside a frame does not schedule another", () => {
    const host = new ManualLoop();
    const loop: FrameLoop = new FrameLoop({ advance: () => loop.stop(), render: () => undefined }, host, null);
    loop.start();
    host.frame();
    expect(host.scheduled).toBe(false);
  });
});
