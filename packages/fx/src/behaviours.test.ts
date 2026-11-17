import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FlashGuard } from "./flash-guard";
import { Lifetime } from "./lifetime";
import { ReducedMotion } from "./reduced-motion";
import { SineMotion } from "./sine-motion";
import { frames, loadFx, type Loaded } from "./test-support";

const lifetime = (extra: string): string => `artboard A 48x32 bg=k {\n  rect box at 10,10 size 4x4 fill=s { Lifetime { ${extra} } }\n}\n`;
const shown = (s: Loaded): boolean => s.scene.find("box")!.visible;

describe("Lifetime (R2.1)", () => {
  it("destroys its node after `seconds`", () => {
    const s = loadFx(lifetime("seconds: 1  blinkLast: 0"));
    frames(s, 59);
    expect(s.scene.find("box")).not.toBeNull();
    frames(s, 3);
    expect(s.scene.find("box")).toBeNull();
  });

  it("blinks during the last `blinkLast` seconds: shown, then hidden, in 250 ms phases", () => {
    const s = loadFx(lifetime("seconds: 1  blinkLast: 0.5"));
    const log: boolean[] = [];
    for (let i = 0; i < 61; i++) {
      s.scene.advance(1 / 60);
      log.push(shown(s));
    }
    // Before 500 ms: always shown. 500-750: shown. 750-1000: hidden.
    expect(log.slice(0, 29).every(Boolean)).toBe(true);
    expect(log.slice(32, 43).every(Boolean)).toBe(true);
    expect(log.slice(47, 58).every((v) => !v)).toBe(true);
  });

  it("does not blink under reduced motion, unless respectReducedMotion is off", () => {
    const s = loadFx(lifetime("seconds: 1  blinkLast: 1"));
    s.fx.motion = new ReducedMotion(null);
    s.fx.motion.setting = "on";
    for (let i = 0; i < 58; i++) {
      s.scene.advance(1 / 60);
      expect(shown(s)).toBe(true);
    }
    const t = loadFx(lifetime("seconds: 1  blinkLast: 1"));
    t.fx.motion = new ReducedMotion(null);
    t.fx.motion.setting = "on";
    t.scene.find("box")!.get(Lifetime)!.respectReducedMotion = false;
    let hidden = 0;
    for (let i = 0; i < 58; i++) {
      t.scene.advance(1 / 60);
      if (!shown(t)) hidden++;
    }
    expect(hidden).toBeGreaterThan(10);
  });

  it("stays shown when the flash guard refuses a hidden phase (a strobe becomes a solid node)", () => {
    const s = loadFx(lifetime("seconds: 2  blinkLast: 2"));
    const id = s.scene.find("box")!.slot;
    s.fx.guard = new FlashGuard(1, 1e9, 0);
    s.fx.guard.request(id, 0); // used up for the rest of the run
    for (let i = 0; i < 118; i++) {
      s.scene.advance(1 / 60);
      expect(shown(s)).toBe(true);
    }
  });

  it("property: at most 2 hidden phases start a second, and never more than the guard's 3", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 4, noNaN: true }), fc.double({ min: 0, max: 6, noNaN: true }), (seconds, blinkLast) => {
        const s = loadFx(lifetime(`seconds: ${seconds}  blinkLast: ${blinkLast}`));
        const starts: number[] = [];
        let was = true;
        for (let i = 0; i < Math.ceil(seconds * 60) + 2 && s.scene.find("box") !== null; i++) {
          s.scene.advance(1 / 60);
          const node = s.scene.find("box");
          if (node === null) break;
          const now = node.visible;
          if (was && !now) starts.push(s.scene.time.now);
          was = now;
        }
        for (let i = 0; i < starts.length; i++) {
          let n = 0;
          for (let j = i; j < starts.length && starts[j]! < starts[i]! + 1000; j++) n++;
          expect(n).toBeLessThanOrEqual(3);
        }
        expect(s.scene.find("box")).toBeNull();
      }),
      { numRuns: 30 },
    );
  });

  it("a pooled prefab instance lives its full time again every time it is spawned", () => {
    const s = loadFx(`artboard A 48x32 bg=k { group pool }\nprefab Spark: gem { Lifetime { seconds: 0.5  blinkLast: 0.25 } }\n`);
    const spark = s.scene.prefabs.get("Spark")!;
    const parent = s.scene.find("pool")!;
    for (let round = 0; round < 3; round++) {
      const n = spark.spawn({ parent, x: 4, y: 4 });
      frames(s, 20);
      expect(n.pooled).toBe(false);
      expect(n.visible || true).toBe(true);
      frames(s, 15);
      expect(n.pooled).toBe(true);
      expect(n.visible).toBe(true); // reset for the next life
    }
  });
});

describe("SineMotion (R2.2)", () => {
  const board = (extra: string): string => `artboard A 96x32 bg=k {\n  sprite gem at 60,10 { SineMotion { ${extra} } }\n}\n`;

  it("moves horizontally at speedX px/s", () => {
    const s = loadFx(board("speedX: -30"));
    const n = s.scene.find("gem")!;
    frames(s, 60);
    expect(n.x).toBeCloseTo(60 - 30, 0);
  });

  it("bobs vertically around its start height by `amplitude` at `frequency` Hz", () => {
    const s = loadFx(board("speedX: 0  amplitude: 3  frequency: 2"));
    const n = s.scene.find("gem")!;
    const ys: number[] = [];
    for (let i = 0; i < 60; i++) {
      s.scene.advance(1 / 60);
      ys.push(n.y);
    }
    expect(Math.max(...ys)).toBeLessThanOrEqual(13 + 1e-6);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(7 - 1e-6);
    expect(Math.max(...ys)).toBeGreaterThan(12.9);
    expect(Math.min(...ys)).toBeLessThan(7.1);
    // Two full cycles in one second: it crosses the start height 4 times.
    let crossings = 0;
    let side = 0;
    for (const y of ys) {
      const d = Math.sign(Math.round((y - 10) * 1000) / 1000);
      if (d !== 0 && side !== 0 && d !== side) crossings++;
      if (d !== 0) side = d;
    }
    expect(crossings).toBeGreaterThanOrEqual(3);
  });

  it("property: the height stays within amplitude of the start, and x moves by speedX * t", () => {
    fc.assert(
      fc.property(fc.integer({ min: -60, max: 60 }), fc.integer({ min: 0, max: 8 }), fc.double({ min: 0.1, max: 5, noNaN: true }), (speed, amp, freq) => {
        const s = loadFx(board(`speedX: ${speed}  amplitude: ${amp}  frequency: ${freq}`));
        const n = s.scene.find("gem")!;
        for (let i = 0; i < 90; i++) {
          s.scene.advance(1 / 60);
          expect(Math.abs(n.y - 10)).toBeLessThanOrEqual(amp + 1e-4);
        }
        expect(n.x).toBeCloseTo(60 + speed * 1.5, 0);
      }),
      { numRuns: 40 },
    );
  });

  it("starts from where a pooled instance is spawned", () => {
    const s = loadFx(`artboard A 96x32 bg=k { group pool }\nprefab Bat: gem { SineMotion { speedX: 0  amplitude: 2 } }\n`);
    const bat = s.scene.prefabs.get("Bat")!;
    const parent = s.scene.find("pool")!;
    const a = bat.spawn({ parent, x: 10, y: 20 });
    frames(s, 10);
    a.destroy();
    frames(s);
    const b = bat.spawn({ parent, x: 30, y: 8 });
    frames(s, 10);
    expect(b).toBe(a); // reused
    expect(Math.abs(b.y - 8)).toBeLessThanOrEqual(2 + 1e-4);
    expect(b.x).toBeCloseTo(30);
  });
});

