import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FlashGuard, SCREEN } from "./flash-guard";

/** Applies a sequence of (region, time) requests and returns the accepted start times by region. */
function run(guard: FlashGuard, calls: readonly (readonly [number, number])[]): Map<number, number[]> {
  const accepted = new Map<number, number[]>();
  for (const [region, now] of calls) {
    if (guard.request(region, now)) {
      const list = accepted.get(region) ?? [];
      list.push(now);
      accepted.set(region, list);
    }
  }
  return accepted;
}

/** The most starts in any half-open window [t, t + 1000) over a sorted list. */
function mostInWindow(starts: readonly number[]): number {
  let best = 0;
  for (let i = 0; i < starts.length; i++) {
    let n = 0;
    for (let j = i; j < starts.length && starts[j]! < starts[i]! + 1000; j++) n++;
    best = Math.max(best, n);
  }
  return best;
}

const calls = fc
  .array(fc.tuple(fc.constantFrom(SCREEN, 0, 1, 2, 7, 300), fc.integer({ min: 0, max: 400 })), { maxLength: 400 })
  .map((steps) => {
    let t = 0;
    return steps.map(([region, gap]) => [region, (t += gap)] as const);
  });

describe("FlashGuard", () => {
  it("property: no region starts more than 3 flashes in any one-second window, for any call pattern", () => {
    fc.assert(
      fc.property(calls, (seq) => {
        const accepted = run(new FlashGuard(3, 1000, 0), seq);
        for (const starts of accepted.values()) expect(mostInWindow(starts)).toBeLessThanOrEqual(3);
      }),
      { numRuns: 300 },
    );
  });

  it("property: with the 334 ms gap of HitFlash, starts are at least 334 ms apart and still at most 3 a second", () => {
    fc.assert(
      fc.property(calls, (seq) => {
        const accepted = run(new FlashGuard(3, 1000, 334), seq);
        for (const starts of accepted.values()) {
          expect(mostInWindow(starts)).toBeLessThanOrEqual(3);
          for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(334);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("property: a refused call never changes what later calls see (refusing is free)", () => {
    fc.assert(
      fc.property(calls, (seq) => {
        const a = new FlashGuard(3, 1000, 0);
        const first = run(a, seq);
        // Replaying only the accepted starts is accepted every time: the guard keeps no trace of refusals.
        const b = new FlashGuard(3, 1000, 0);
        const replay: (readonly [number, number])[] = [];
        for (const [region, starts] of first) for (const t of starts) replay.push([region, t]);
        replay.sort((x, y) => x[1] - y[1]);
        const second = run(b, replay);
        expect([...second.entries()].sort()).toEqual([...first.entries()].sort());
      }),
      { numRuns: 100 },
    );
  });

  it("property: a region that waits long enough is always allowed (it never locks up)", () => {
    fc.assert(
      fc.property(calls, fc.integer({ min: 1000, max: 5000 }), (seq, wait) => {
        const guard = new FlashGuard(3, 1000, 334);
        run(guard, seq);
        const last = seq.length === 0 ? 0 : seq[seq.length - 1]![1];
        for (const region of [SCREEN, 0, 1, 2, 7, 300]) expect(guard.request(region, last + wait)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it("allows three flashes, refuses the fourth until a second after the first", () => {
    const g = new FlashGuard(3, 1000, 0);
    expect([0, 100, 200].map((t) => g.request(5, t))).toEqual([true, true, true]);
    expect(g.request(5, 300)).toBe(false);
    expect(g.request(5, 999)).toBe(false);
    expect(g.request(5, 1000)).toBe(true);
    expect(g.refused).toBe(2);
  });

  it("a call within 334 ms of the last start is refused (HitFlash rule)", () => {
    const g = new FlashGuard(3, 1000, 334);
    expect(g.request(1, 0)).toBe(true);
    expect(g.request(1, 333)).toBe(false);
    expect(g.request(1, 334)).toBe(true);
  });

  it("regions are independent, and the screen is a region of its own", () => {
    const g = new FlashGuard(1, 1000, 0);
    expect(g.request(0, 0)).toBe(true);
    expect(g.request(1, 0)).toBe(true);
    expect(g.request(SCREEN, 0)).toBe(true);
    expect(g.request(0, 10)).toBe(false);
    expect(g.request(SCREEN, 10)).toBe(false);
  });

  it("time going backwards starts a new run; forget and clear drop history", () => {
    const g = new FlashGuard(1, 1000, 0);
    expect(g.request(2, 5000)).toBe(true);
    expect(g.request(2, 5100)).toBe(false);
    expect(g.request(2, 10)).toBe(true);
    g.forget(2);
    expect(g.request(2, 11)).toBe(true);
    g.clear();
    expect(g.request(2, 12)).toBe(true);
    expect(g.refused).toBe(0);
  });

  it("grows to any region number and rejects invalid ones", () => {
    const g = new FlashGuard();
    expect(g.request(100000, 0)).toBe(true);
    expect(g.request(-5, 0)).toBe(false);
    g.forget(10_000_000);
  });
});

