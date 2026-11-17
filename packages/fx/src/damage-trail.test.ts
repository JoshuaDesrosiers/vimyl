import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DamageTrail } from "./damage-trail";
import { frames, loadFx, pixelsOf, type Loaded } from "./test-support";

const SRC = (trail = ""): string => `viewmodel Player { hp: number = 100 range 0..100 }
artboard A 64x16 bg=k {
  nineslice hp_bar: bar at 4,4 size 52x6 {
    progress hp_fill: fill bind Player.hp / 100 { DamageTrail { ${trail} } }
  }
}
`;
const trailOf = (s: Loaded): DamageTrail => s.scene.find("hp_fill")!.get(DamageTrail)!;
const setHp = (s: Loaded, hp: number): void => void (s.scene.viewModels.get("Player")!.data.hp = hp);
const valueOf = (s: Loaded): number => s.scene.pvalue[s.scene.find("hp_fill")!.slot]!;

/** Runs frames until the trail has reached the value (or `max` frames), returns the frames it took. */
function settle(s: Loaded, max = 5000): number {
  let n = 0;
  while (trailOf(s).trail > valueOf(s) && n < max) {
    frames(s);
    n++;
  }
  return n;
}

describe("DamageTrail (R1.3)", () => {
  it("starts at the value, and holds the lost segment for `hold` ms before it shrinks at `rate` percent per second", () => {
    const s = loadFx(SRC("hold: 350  rate: 45"));
    frames(s, 2);
    expect(trailOf(s).trail).toBeCloseTo(1);
    setHp(s, 40);
    frames(s); // the bar drops; the drop is noticed
    expect(valueOf(s)).toBeCloseTo(0.4);
    expect(trailOf(s).trail).toBeCloseTo(1);
    frames(s, 19); // 20 frames after the drop = 333 ms: still holding
    expect(trailOf(s).trail).toBeCloseTo(1);
    frames(s, 2); // past 350 ms: shrinking
    expect(trailOf(s).trail).toBeLessThan(1);
    const t0 = trailOf(s).trail;
    frames(s, 6);
    expect(t0 - trailOf(s).trail).toBeCloseTo((0.45 * 6) / 60, 3);
  });

  it("a rising value snaps the trail to it", () => {
    const s = loadFx(SRC());
    frames(s, 2);
    setHp(s, 30);
    frames(s, 10);
    expect(trailOf(s).trail).toBeGreaterThan(0.9);
    settle(s);
    expect(trailOf(s).trail).toBeCloseTo(0.3);
    setHp(s, 80); // above the trail now: it snaps, it does not grow gradually
    frames(s);
    expect(trailOf(s).trail).toBeCloseTo(0.8);
    setHp(s, 100);
    setHp(s, 90);
    frames(s);
    expect(trailOf(s).trail).toBeCloseTo(0.9);
  });

  it("a second hit restarts the hold", () => {
    const s = loadFx(SRC("hold: 350  rate: 45"));
    frames(s, 2);
    setHp(s, 80);
    frames(s, 30); // shrinking since ~21 frames
    const mid = trailOf(s).trail;
    expect(mid).toBeLessThan(1);
    setHp(s, 60);
    frames(s, 10); // within the new hold
    expect(trailOf(s).trail).toBeCloseTo(mid);
  });

  it("property: the trail is never below the value, never above 1, and never grows by itself", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 1, max: 40 })), { minLength: 1, maxLength: 12 }), fc.integer({ min: 0, max: 800 }), fc.integer({ min: 5, max: 120 }), (script, hold, rate) => {
        const s = loadFx(SRC(`hold: ${hold}  rate: ${rate}`));
        frames(s, 2);
        let prev = trailOf(s).trail;
        for (const [hp, wait] of script) {
          setHp(s, hp);
          for (let i = 0; i < wait; i++) {
            frames(s);
            const t = trailOf(s).trail;
            expect(t).toBeGreaterThanOrEqual(valueOf(s) - 1e-6);
            expect(t).toBeLessThanOrEqual(1 + 1e-6);
            // It may only grow when the value grew (a snap), and then it equals the value.
            if (t > prev + 1e-6) expect(t).toBeCloseTo(valueOf(s), 5);
            prev = t;
          }
        }
      }),
      { numRuns: 60 },
    );
  });

  it("property: after a drop the trail reaches the value within hold + delta/rate seconds", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 99 }), fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 5, max: 200 }), (hp, hold, rate) => {
        const s = loadFx(SRC(`hold: ${hold}  rate: ${rate}`));
        frames(s, 2);
        setHp(s, hp);
        frames(s); // the drop is seen
        const delta = (100 - hp) / 100; // fraction of the bar
        const budgetMs = hold + (delta * 100 * 1000) / rate;
        const took = settle(s) + 1;
        // A frame is 16.67 ms; allow the frame the drop landed in and the one that finishes the shrink.
        expect(took * (1000 / 60)).toBeLessThanOrEqual(budgetMs + 3 * (1000 / 60));
        expect(trailOf(s).trail).toBeCloseTo(hp / 100, 5);
      }),
      { numRuns: 100 },
    );
  });

  it("the lost segment is drawn right of the fill, in the trail color, and goes when the trail has shrunk", () => {
    const s = loadFx(SRC("color: r  hold: 100  rate: 100"));
    frames(s, 2);
    setHp(s, 50);
    frames(s, 2);
    const px = pixelsOf(s);
    const red = (() => {
      const c = s.fx.color("r".charCodeAt(0));
      return s.assets.lutRow(c >> 8)[c & 255]!;
    })();
    const green = (() => {
      const c = s.fx.color("g".charCodeAt(0));
      return s.assets.lutRow(c >> 8)[c & 255]!;
    })();
    // The bar's inside is 48 px wide from x=6, rows 6..7. Half full: green on x 6..29, the trail red on x 30..53.
    const at = (x: number, y: number): number => px[y * 64 + x]!;
    expect(at(10, 6)).toBe(green);
    expect(at(29, 7)).toBe(green);
    expect(at(30, 6)).toBe(red);
    expect(at(53, 7)).toBe(red);
    expect(at(54, 6)).not.toBe(red);
    frames(s, 60);
    const after = pixelsOf(s);
    expect(after[6 * 64 + 40]).not.toBe(red);
  });

  it("disabling the component removes the trail from the picture", () => {
    const s = loadFx(SRC());
    frames(s, 2);
    setHp(s, 10);
    frames(s, 2);
    expect(s.fx.trailFrac[s.scene.find("hp_fill")!.slot]).toBeGreaterThan(0.5);
    trailOf(s).enabled = false;
    expect(s.fx.trailFrac[s.scene.find("hp_fill")!.slot]).toBe(-1);
  });
});

