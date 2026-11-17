/** Motion and flash safety (R3) and the rate property (R6.3). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { HitFlash, Lifetime, ReducedMotion, SCREEN, FlashGuard, type MediaQueryLike } from "@griddle/fx";
import { BlinkGuard } from "./blink-guard";
import { A11ySettings } from "./settings";
import { MemoryStorage, loadA11y } from "./test-support";

/** Largest number of `starts` that fall in any half-open window of `windowMs`. */
function worstWindow(starts: readonly number[], windowMs: number): number {
  let worst = 0;
  for (let i = 0; i < starts.length; i++) {
    let n = 0;
    for (let j = i; j < starts.length && starts[j]! - starts[i]! < windowMs; j++) n++;
    worst = Math.max(worst, n);
  }
  return worst;
}

describe("FlashGuard rate property (R6.3)", () => {
  it("for any sequence of flash requests, starts per region per second are at most 3", () => {
    const request = fc.record({ region: fc.constantFrom(SCREEN, 0, 1, 2, 7), dt: fc.integer({ min: 0, max: 700 }) });
    fc.assert(
      fc.property(fc.array(request, { minLength: 1, maxLength: 200 }), (requests) => {
        const guard = new FlashGuard(3, 1000);
        let now = 0;
        const starts = new Map<number, number[]>();
        for (const r of requests) {
          now += r.dt;
          if (guard.request(r.region, now)) starts.set(r.region, [...(starts.get(r.region) ?? []), now]);
        }
        for (const [region, times] of starts) expect(worstWindow(times, 1000), `region ${region}`).toBeLessThanOrEqual(3);
      }),
      { numRuns: 300 },
    );
  });

  it("the guard `a11y` installs is the one the fx components use, with the 334 ms gap", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {\n  sprite gem at 10,10 { HitFlash { } }\n}`);
    expect(t.fx.guard).toBe(t.a11y.guard);
    const flash = t.scene.find("gem")!.get(HitFlash)!;
    t.scene.advance(1 / 60);
    const started: number[] = [];
    for (let i = 0; i < 180; i++) {
      t.scene.advance(1 / 60);
      if (flash.play()) started.push(t.scene.time.now);
    }
    expect(started.length).toBeGreaterThan(5);
    expect(worstWindow(started, 1000)).toBeLessThanOrEqual(3);
  });

  it("full-screen effects share the SCREEN region of the same guard", () => {
    const t = loadA11y();
    const a = t.a11y.guard;
    const hits = [0, 400, 800, 900, 1000, 1200].filter((ms) => a.request(SCREEN, ms));
    // 900 and 1000 are inside the 334 ms gap; 1200 is a second after the first start.
    expect(hits).toEqual([0, 400, 800, 1200]);
  });
});

describe("BlinkGuard: blink timelines and scripts (R3.2)", () => {
  /** Drives `visible` of one node with `pattern(frame)` for `frames` frames and returns the times it was really hidden from. */
  function run(pattern: (frame: number) => boolean, frames: number, reduced: boolean): number[] {
    const t = loadA11y(`artboard A 96x64 bg=k {\n  sprite gem at 10,10\n}`);
    t.a11y.settings.reducedMotion = reduced ? "on" : "off";
    const node = t.scene.find("gem")!;
    const hidden: number[] = [];
    let shown = true;
    for (let f = 0; f < frames; f++) {
      t.scene.advance(1 / 60);
      node.visible = pattern(f);
      t.a11y.update();
      if (shown && !node.visible) hidden.push(t.scene.time.now);
      shown = node.visible;
    }
    return hidden;
  }

  it("a 15 Hz strobe becomes at most three hides a second, and the node ends up shown", () => {
    const hidden = run((f) => f % 4 < 2, 240, false);
    expect(hidden.length).toBeGreaterThan(0);
    expect(worstWindow(hidden, 1000)).toBeLessThanOrEqual(3);
  });

  it("property: for any pattern of visibility changes, hides per second are at most 3, and at most 1 under reduced motion", () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 30, maxLength: 360 }), fc.boolean(), (bits, reduced) => {
        const hidden = run((f) => bits[f % bits.length]!, 360, reduced);
        expect(worstWindow(hidden, 1000)).toBeLessThanOrEqual(reduced ? 1 : 3);
      }),
      { numRuns: 60 },
    );
  });

  it("a slow blink (the hud's own: about 1.3 flashes a second) is left alone", () => {
    const hidden = run((f) => f % 45 < 22, 270, false);
    expect(hidden.length).toBe(6);
  });

  it("a real, lasting hide is allowed and stays hidden", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {\n  sprite gem at 10,10\n}`);
    const node = t.scene.find("gem")!;
    t.advance(3);
    node.visible = false;
    t.advance(120);
    expect(node.visible).toBe(false);
    expect(t.a11y.blink.refused).toBe(0);
  });

  it("nodes that are pooled, inactive or destroyed are not blinking", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {\n  sprite gem at 10,10\n}`);
    const node = t.scene.find("gem")!;
    t.advance(3);
    node.active = false;
    for (let i = 0; i < 30; i++) {
      node.visible = i % 2 === 0;
      t.advance();
    }
    expect(t.a11y.blink.refused).toBe(0);
  });

  it("can be switched off", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {\n  sprite gem at 10,10\n}`);
    t.a11y.blink.enabled = false;
    const node = t.scene.find("gem")!;
    for (let i = 0; i < 60; i++) {
      node.visible = i % 2 === 0;
      t.advance();
    }
    expect(t.a11y.blink.refused).toBe(0);
    expect(new BlinkGuard(t.scene, new FlashGuard(), new FlashGuard(), new ReducedMotion(null)).enabled).toBe(true);
  });

  it("Lifetime's blink (already guarded) passes through the watcher unharmed", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {\n  sprite gem at 10,10 { Lifetime { seconds: 3  blinkLast: 2 } }\n}`);
    const node = t.scene.find("gem")!;
    t.a11y.settings.reducedMotion = "off";
    expect(node.get(Lifetime)).not.toBeNull();
    const hidden: number[] = [];
    let shown = true;
    for (let i = 0; i < 170; i++) {
      t.advance();
      if (shown && !node.visible) hidden.push(t.scene.time.now);
      shown = node.visible;
    }
    expect(hidden.length).toBeGreaterThan(0);
    expect(worstWindow(hidden, 1000)).toBeLessThanOrEqual(3);
  });
});

describe("reduced motion (R3.1, R3.3)", () => {
  function fakeMedia(initial: boolean): { query: MediaQueryLike; set(v: boolean): void } {
    const listeners: ((e: { matches: boolean }) => void)[] = [];
    const query = {
      matches: initial,
      addEventListener: (_t: "change", fn: (e: { matches: boolean }) => void) => void listeners.push(fn),
      removeEventListener: () => undefined,
    };
    return {
      query,
      set(v) {
        listeners.forEach((fn) => fn({ matches: v }));
      },
    };
  }

  it("follows the system preference live, and the setting overrides it: auto, on, off", () => {
    const m = fakeMedia(false);
    const motion = new ReducedMotion(() => m.query);
    const settings = new A11ySettings({ gameId: "x", storage: null, motion });
    expect(settings.reducedMotion).toBe("auto");
    expect(motion.on).toBe(false);
    m.set(true);
    expect(motion.on).toBe(true);
    settings.reducedMotion = "off";
    expect(motion.on).toBe(false);
    settings.reducedMotion = "on";
    m.set(false);
    expect(motion.on).toBe(true);
    settings.reducedMotion = "auto";
    expect(motion.on).toBe(false);
  });

  it("the fx components read the player's setting: HitFlash does not start under `on`, starts under `off`", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {\n  sprite gem at 10,10 { HitFlash { } }\n}`);
    const flash = t.scene.find("gem")!.get(HitFlash)!;
    expect(t.fx.motion).toBe(t.a11y.motion);
    t.a11y.settings.reducedMotion = "on";
    expect(flash.play()).toBe(false);
    t.a11y.settings.reducedMotion = "off";
    t.scene.advance(1 / 60);
    expect(flash.play()).toBe(true);
  });

  it("a component with respectReducedMotion: false still flashes under `on`", () => {
    const t = loadA11y(`artboard A 96x64 bg=k {\n  sprite gem at 10,10 { HitFlash { respectReducedMotion: false } }\n}`);
    t.a11y.settings.reducedMotion = "on";
    expect(t.scene.find("gem")!.get(HitFlash)!.play()).toBe(true);
  });

  it("the setting is saved with the others", () => {
    const storage = new MemoryStorage();
    new A11ySettings({ gameId: "g", storage }).reducedMotion = "on";
    expect(new A11ySettings({ gameId: "g", storage }).reducedMotion).toBe("on");
  });
});
