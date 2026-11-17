import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LUT_WIDTH, PASS_INTS, type PostPass } from "./backend";
import { packRGBA } from "./color";
import { DitherVignettePass, OutlinePass, PaletteLockPass, ScanlinesPass, getPostPass, postPassNames, registerPostPass } from "./post";

/** Runs one registered pass on the CPU. */
function run(pass: PostPass, src: Uint32Array, w: number, h: number, lut = new Uint32Array(LUT_WIDTH)): Uint32Array {
  const def = getPostPass(pass.name)!;
  const dst = new Uint32Array(src.length);
  const u = new Int32Array(PASS_INTS);
  u.set(pass.uniforms());
  def.cpu(src, dst, w, h, u, lut);
  return dst;
}

const rgba = (r: number, g: number, b: number): number => packRGBA(r, g, b, 255);
const pixels = (w: number, h: number): fc.Arbitrary<Uint32Array> =>
  fc
    .uint32Array({ minLength: w * h, maxLength: w * h })
    .map((a) => a.map((v) => (v % 5 === 0 ? 0 : (v | 0xff000000) >>> 0)));

describe("post pass registry (R4.2)", () => {
  it("ships the four built-ins", () => {
    for (const n of ["Scanlines", "DitherVignette", "PaletteLock", "Outline"]) expect(postPassNames()).toContain(n);
  });

  it("registerPostPass accepts a custom pass and rejects ones without griddle_pass", () => {
    const def = {
      glsl: "vec4 griddle_pass(ivec2 px, vec4 src) { return vec4(1.0 - src.rgb, src.a); }",
      cpu: (src: Uint32Array, dst: Uint32Array) => {
        for (let i = 0; i < src.length; i++) dst[i] = ((src[i]! ^ 0x00ffffff) >>> 0) >>> 0;
      },
    };
    expect(registerPostPass("Invert", def)).toBeNull();
    expect(getPostPass("Invert")).toBe(def);
    expect(registerPostPass("Bad", { glsl: "void main() {}", cpu: () => undefined })?.code).toBe("render/bad-pass");
    expect(registerPostPass("", def)?.code).toBe("render/bad-pass");
    expect(getPostPass("Bad")).toBeUndefined();
  });

  it("every built-in defines griddle_pass and the unit-less parameter layout fits", () => {
    for (const n of ["Scanlines", "DitherVignette", "PaletteLock", "Outline"]) expect(getPostPass(n)!.glsl).toMatch(/griddle_pass/);
    expect(new DitherVignettePass().uniforms().length).toBeLessThanOrEqual(PASS_INTS);
  });
});

describe("Scanlines", () => {
  it("darkens odd rows only, and strength 0 changes nothing", () => {
    const src = new Uint32Array(4 * 4).fill(rgba(200, 100, 50));
    const out = run(new ScanlinesPass(0.5), src, 4, 4);
    expect(out[0]).toBe(rgba(200, 100, 50));
    expect(out[4]).toBe(rgba((200 * 128 + 128) >> 8, (100 * 128 + 128) >> 8, (50 * 128 + 128) >> 8));
    expect(out[8]).toBe(src[8]);
    expect(run(new ScanlinesPass(0), src, 4, 4)).toEqual(src);
  });

  it("strength 1 turns odd rows black but keeps alpha; clamps out-of-range strengths", () => {
    const src = new Uint32Array(4).fill(rgba(255, 255, 255));
    expect(run(new ScanlinesPass(5), src, 2, 2)[2]).toBe(rgba(0, 0, 0));
    expect(new ScanlinesPass(-3).uniforms()[0]).toBe(256);
  });

  it("property: even rows never change, odd rows never get brighter", () => {
    fc.assert(
      fc.property(pixels(6, 6), fc.double({ min: 0, max: 1, noNaN: true }), (src, s) => {
        const out = run(new ScanlinesPass(s), src, 6, 6);
        for (let y = 0; y < 6; y++) {
          for (let x = 0; x < 6; x++) {
            const a = src[y * 6 + x]!;
            const b = out[y * 6 + x]!;
            if (y % 2 === 0) expect(b).toBe(a);
            else {
              expect(b >>> 24).toBe(a >>> 24);
              expect(b & 255).toBeLessThanOrEqual(a & 255);
              expect((b >>> 8) & 255).toBeLessThanOrEqual((a >>> 8) & 255);
              expect((b >>> 16) & 255).toBeLessThanOrEqual((a >>> 16) & 255);
            }
          }
        }
      }),
    );
  });
});

describe("DitherVignette", () => {
  const fade = rgba(10, 20, 30);
  const count = (out: Uint32Array, src: Uint32Array): number => out.reduce((n, v, i) => n + (v !== src[i] ? 1 : 0), 0);

  it("leaves the center alone and fades the corners to the fade color", () => {
    const src = new Uint32Array(33 * 33).fill(rgba(255, 255, 255));
    const out = run(new DitherVignettePass(0.5, 0.2, fade), src, 33, 33);
    expect(out[16 * 33 + 16]).toBe(src[0]);
    for (const i of [0, 32, 32 * 33, 33 * 33 - 1]) expect(out[i]).toBe(fade);
  });

  it("a radius of 2 fades nothing", () => {
    const src = new Uint32Array(20 * 20).fill(rgba(255, 255, 255));
    expect(count(run(new DitherVignettePass(2, 1, fade), src, 20, 20), src)).toBe(0);
  });

  it("keeps the source alpha", () => {
    const src = new Uint32Array(8 * 8).fill(packRGBA(255, 255, 255, 255));
    src[0] = 0;
    const out = run(new DitherVignettePass(0, 0.01, fade), src, 8, 8);
    expect(out[0]! >>> 24).toBe(0);
    expect(out[1]! >>> 24).toBe(255);
  });

  it("property: a larger radius fades a subset of the pixels", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 40 }),
        fc.integer({ min: 2, max: 40 }),
        fc.double({ min: 0, max: 1.5, noNaN: true }),
        fc.double({ min: 0, max: 1.5, noNaN: true }),
        fc.double({ min: 0.01, max: 1, noNaN: true }),
        (w, h, a, b, soft) => {
          const [lo, hi] = a < b ? [a, b] : [b, a];
          const src = new Uint32Array(w * h).fill(rgba(255, 255, 255));
          const small = run(new DitherVignettePass(lo, soft, fade), src, w, h);
          const large = run(new DitherVignettePass(hi, soft, fade), src, w, h);
          for (let i = 0; i < src.length; i++) if (large[i] !== src[i]) expect(small[i]).toBe(fade);
        },
      ),
    );
  });
});

describe("PaletteLock", () => {
  const lut = new Uint32Array(2 * LUT_WIDTH);
  lut.set([0, rgba(0, 0, 0), rgba(255, 255, 255), rgba(255, 0, 0)], 0);
  lut.set([0, rgba(0, 0, 255), rgba(0, 255, 0)], LUT_WIDTH);

  it("snaps to the nearest color of the chosen row, transparent pixels stay", () => {
    const src = Uint32Array.of(rgba(10, 10, 10), rgba(240, 230, 200), rgba(200, 30, 20), 0);
    expect(Array.from(run(new PaletteLockPass(0), src, 4, 1, lut))).toEqual([rgba(0, 0, 0), rgba(255, 255, 255), rgba(255, 0, 0), 0]);
    expect(Array.from(run(new PaletteLockPass(1), src, 4, 1, lut))).toEqual([rgba(0, 0, 255), rgba(0, 255, 0), rgba(0, 255, 0), 0]);
  });

  it("the first of two equally near colors wins", () => {
    const tie = new Uint32Array(LUT_WIDTH);
    tie.set([0, rgba(0, 0, 0), rgba(20, 0, 0)]);
    expect(run(new PaletteLockPass(0), Uint32Array.of(rgba(10, 0, 0)), 1, 1, tie)[0]).toBe(rgba(0, 0, 0));
  });

  it("an empty row leaves pixels as they are", () => {
    const src = Uint32Array.of(rgba(1, 2, 3));
    expect(run(new PaletteLockPass(0), src, 1, 1, new Uint32Array(LUT_WIDTH))).toEqual(src);
  });

  it("property: every opaque output pixel is a palette color, and locking twice changes nothing", () => {
    fc.assert(
      fc.property(pixels(5, 5), (src) => {
        const once = run(new PaletteLockPass(0), src, 5, 5, lut);
        const colors = new Set([rgba(0, 0, 0), rgba(255, 255, 255), rgba(255, 0, 0)]);
        for (let i = 0; i < once.length; i++) {
          if (src[i]! >>> 24 === 0) expect(once[i]).toBe(src[i]);
          else expect(colors.has(once[i]!)).toBe(true);
        }
        expect(run(new PaletteLockPass(0), once, 5, 5, lut)).toEqual(once);
      }),
    );
  });
});

describe("Outline", () => {
  const bg = rgba(1, 2, 3);
  const ink = rgba(250, 0, 250);

  it("outlines background pixels that touch art in the 4-neighborhood, not the diagonal", () => {
    const src = new Uint32Array(5 * 5).fill(bg);
    src[2 * 5 + 2] = rgba(9, 9, 9);
    const out = run(new OutlinePass(bg, ink), src, 5, 5);
    const at = (x: number, y: number): number => out[y * 5 + x]!;
    expect([at(1, 2), at(3, 2), at(2, 1), at(2, 3)]).toEqual([ink, ink, ink, ink]);
    expect([at(1, 1), at(3, 3), at(0, 0)]).toEqual([bg, bg, bg]);
    expect(at(2, 2)).toBe(rgba(9, 9, 9));
  });

  it("property: only background pixels change, each at most once, and art is untouched", () => {
    const art = fc.uint8Array({ minLength: 36, maxLength: 36 }).map((a) => Uint32Array.from(a, (v) => (v % 3 === 0 ? rgba(7, 7, 7) : bg)));
    fc.assert(
      fc.property(art, (src) => {
        const out = run(new OutlinePass(bg, ink), src, 6, 6);
        for (let i = 0; i < 36; i++) {
          if (src[i] !== bg) expect(out[i]).toBe(src[i]);
          else expect([bg, ink]).toContain(out[i]);
        }
      }),
    );
  });

  it("a fully transparent background works", () => {
    const src = new Uint32Array(9);
    src[4] = rgba(5, 5, 5);
    const out = run(new OutlinePass(0, ink), src, 3, 3);
    expect(out[1]).toBe(ink);
    expect(out[0]).toBe(0);
  });
});
