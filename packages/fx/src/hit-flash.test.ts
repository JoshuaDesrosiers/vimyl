import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { HitFlash } from "./hit-flash";
import { ReducedMotion } from "./reduced-motion";
import { frames, loadFx, pixelsOf, type Loaded } from "./test-support";

const board = (extra = "frames: 4"): string => `artboard A 32x16 bg=k {\n  sprite gem at 10,4 { HitFlash { ${extra} } }\n}\n`;
const flash = (s: Loaded): HitFlash => s.scene.find("gem")!.get(HitFlash)!;
/** The packed color of a palette char. */
const color = (s: Loaded, ch: string): number => {
  const c = s.fx.color(ch.charCodeAt(0));
  return s.assets.lutRow(c >> 8)[c & 255]!;
};

describe("HitFlash (R1.1)", () => {
  it("tints the sprite one solid palette color for `frames` frames, then stops", () => {
    const s = loadFx(board("frames: 3  color: r"));
    frames(s);
    const base = pixelsOf(s);
    expect(flash(s).play()).toBe(true);
    const seen: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      seen.push(s.fx.tintColor(s.scene.find("gem")!.slot) >= 0);
      s.scene.advance(1 / 60);
    }
    // play() ran before frame 0's render in this loop: the tint shows for exactly 3 frames, counting the one it started in.
    expect(seen).toEqual([true, true, true, false, false, false]);
    expect(pixelsOf(s)).toEqual(base);
  });

  it("every opaque pixel of the sprite turns the flash color; transparent ones and the rest stay", () => {
    const s = loadFx(board("frames: 4  color: r"));
    frames(s);
    const base = pixelsOf(s);
    flash(s).play();
    const lit = pixelsOf(s);
    const red = color(s, "r");
    const w = 32;
    let changed = 0;
    for (let i = 0; i < lit.length; i++) {
      const x = i % w;
      const y = (i / w) | 0;
      const inGem = x >= 10 && x < 15 && y >= 4 && y < 9;
      if (inGem && base[i] !== color(s, "k")) {
        expect(lit[i], `pixel ${x},${y}`).toBe(red);
        changed++;
      } else expect(lit[i], `pixel ${x},${y}`).toBe(base[i]);
    }
    expect(changed).toBe(13); // the gem has 13 opaque pixels
  });

  it("frames are capped at 10 and floored at 1", () => {
    for (const [asked, shown] of [
      [50, 10],
      [0, 1],
    ] as const) {
      const s = loadFx(board(`frames: ${asked === 50 ? 10 : 1}`));
      const h = flash(s);
      h.frames = asked; // an edit past the schema range (a script)
      h.play();
      let n = 0;
      while (h.flashing && n < 30) {
        frames(s);
        n++;
      }
      expect(n).toBe(shown);
    }
  });

  it("a call within 334 ms of the last start does not start a new flash", () => {
    const s = loadFx(board("frames: 2"));
    const h = flash(s);
    expect(h.play()).toBe(true);
    frames(s, 20); // 333 ms
    expect(h.play()).toBe(false);
    frames(s, 2); // 367 ms
    expect(h.play()).toBe(true);
  });

  it("property: for any pattern of play() calls, flash starts in any one-second window are at most 3", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 3 }), { minLength: 1, maxLength: 480 }), (pattern) => {
        const s = loadFx(board("frames: 10"));
        const h = flash(s);
        const starts: number[] = [];
        for (const calls of pattern) {
          for (let k = 0; k < calls; k++) if (h.play()) starts.push(s.scene.time.now);
          s.scene.advance(1 / 60);
        }
        for (let i = 0; i < starts.length; i++) {
          let n = 0;
          for (let j = i; j < starts.length && starts[j]! < starts[i]! + 1000; j++) n++;
          expect(n).toBeLessThanOrEqual(3);
          if (i > 0) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(334);
        }
      }),
      { numRuns: 60 },
    );
  });

  it("under reduced motion it does not flash, unless respectReducedMotion is off", () => {
    const s = loadFx(board());
    s.fx.motion = new ReducedMotion(null);
    s.fx.motion.setting = "on";
    expect(flash(s).play()).toBe(false);
    expect(s.fx.tintColor(s.scene.find("gem")!.slot)).toBe(-1);
    flash(s).respectReducedMotion = false;
    expect(flash(s).play()).toBe(true);
  });

  it("disabling the component removes a running tint", () => {
    const s = loadFx(board("frames: 10"));
    const h = flash(s);
    h.play();
    expect(h.flashing).toBe(true);
    h.enabled = false;
    expect(h.flashing).toBe(false);
    expect(s.fx.tintColor(s.scene.find("gem")!.slot)).toBe(-1);
  });

  it("a flash on one node does not tint another", () => {
    const s = loadFx(`artboard A 32x16 bg=k {\n  sprite gem at 2,4 { HitFlash { } }\n  sprite gem_2: gem at 20,4 { HitFlash { } }\n}\n`);
    s.scene.find("gem")!.get(HitFlash)!.play();
    expect(s.fx.tintColor(s.scene.find("gem")!.slot)).toBeGreaterThanOrEqual(0);
    expect(s.fx.tintColor(s.scene.find("gem_2")!.slot)).toBe(-1);
  });
});

