import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ShelfAtlas } from "./atlas-packer";
import { LUT_WIDTH } from "./backend";
import { DrawList, LOOK_MASK, STRIDE, lookBits } from "./draw-list";
import { compose, rasterize } from "./raster";
import { fakeWebGL2 } from "./test-fakes";
import { loadForRender } from "./test-scenes";

const BLACK = 0xff000000 | 0;
const WHITE = 0xffffffff | 0;
const chan = (c: number, sh: number) => (c >>> sh) & 255;

describe("compose (CPU reference of opacity and blend modes)", () => {
  it("normal mixes by alpha; full alpha is a plain copy, zero alpha changes nothing", () => {
    expect(compose(BLACK, WHITE, 255, 0)).toBe(WHITE);
    expect(compose(BLACK, WHITE, 0, 0)).toBe(BLACK);
    expect(chan(compose(BLACK, WHITE, 128, 0), 0)).toBe(128);
  });

  it("add brightens and clamps, multiply darkens, screen lightens", () => {
    const gray = 0xff808080 | 0;
    expect(compose(gray, gray, 255, 1)).toBe(WHITE);
    expect(chan(compose(gray, gray, 255, 2), 0)).toBe(64);
    expect(chan(compose(gray, gray, 255, 3), 0)).toBe(191); // 128 + 128 * 127 / 255, truncated
    expect(compose(gray, WHITE, 255, 2)).toBe(gray); // multiply by white is identity
    expect(compose(gray, BLACK, 255, 3)).toBe(gray); // screen with black is identity
  });

  it("property: channels stay in 0..255 and the destination alpha never drops", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffff }), fc.integer({ min: 0, max: 0xffffff }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 3 }), fc.integer({ min: 0, max: 255 }), (d, s, a, mode, da) => {
        const dst = ((da << 24) | d) | 0;
        const out = compose(dst, (0xff000000 | s) | 0, a, mode);
        return out >>> 24 >= da && [0, 8, 16].every((sh) => chan(out, sh) >= 0 && chan(out, sh) <= 255);
      }),
    );
  });
});

describe("rasterize with look bits", () => {
  it("draws a half-transparent white quad over black as mid gray, and an opaque one unchanged", () => {
    const lut = new Uint32Array(LUT_WIDTH);
    lut[1] = WHITE >>> 0;
    const out = new Uint32Array(4).fill(BLACK >>> 0);
    const list = new DrawList();
    list.look = lookBits(128, 0);
    list.solid(0, 0, 2, 1, 0, 1);
    list.look = 0;
    list.solid(0, 1, 2, 1, 0, 1);
    rasterize(list, new Uint8Array(1), 1, lut, out, 2, 2);
    expect(chan(out[0]!, 0)).toBe(128);
    expect(out[2]).toBe(WHITE >>> 0);
  });

  it("clear() drops the look so the next frame starts opaque", () => {
    const list = new DrawList();
    list.look = lookBits(10, 3);
    list.clear();
    list.solid(0, 0, 1, 1, 0, 1);
    expect(list.data[9]! & LOOK_MASK).toBe(0);
  });
});

const SRC = `griddle 1
palette p {
  . transparent
  k #000000
  w #ffffff
}
artboard A 8x8 bg=k {
  group g opacity=0.5 blend=add {
    rect a at 0,0 size 2x2 fill=w
    rect b at 2,0 size 2x2 fill=w opacity=0.5 blend=multiply
  }
  rect c at 4,0 size 2x2 fill=w opacity=0
  rect d at 6,0 size 2x2 fill=w
}
`;

describe("SceneRenderer: opacity and blend", () => {
  it("multiplies opacity down the tree, inherits blend unless overridden, skips invisible nodes, leaves plain nodes opaque", () => {
    const s = loadForRender(SRC);
    s.renderer.draw(s.scene);
    const list = s.renderer.list;
    const flags = (i: number) => list.data[i * STRIDE + 9]! & LOOK_MASK;
    expect(list.count).toBe(3); // c (opacity 0) is skipped
    expect(flags(0)).toBe(lookBits(128, 1));
    expect(flags(1)).toBe(lookBits(64, 2));
    expect(flags(2)).toBe(0);
  });

  it("opacity is a timeline/binding property, clamped to 0..1", () => {
    const s = loadForRender(SRC);
    const d = s.scene.find("d")!;
    d.opacity = 3;
    expect(d.opacity).toBe(1);
    d.opacity = -1;
    expect(d.opacity).toBe(0);
    d.blend = "screen";
    expect(d.blend).toBe("screen");
    d.blend = "bogus";
    expect(d.blend).toBe("normal");
  });
});

describe("WebGL2: blend runs", () => {
  it("one draw with blending off when no quad has a look; one draw per blend-mode run otherwise, blending off again after", () => {
    const f = fakeWebGL2({});
    const atlas = new ShelfAtlas(8, 8);
    atlas.add(1, 1, Uint8Array.of(1));
    const lut = new Uint32Array(LUT_WIDTH);
    lut[1] = WHITE >>> 0;
    f.backend.uploadAtlas(atlas);
    f.backend.setPalette(0, lut);
    const list = new DrawList();
    list.solid(0, 0, 1, 1, 0, 1);
    f.backend.begin({ w: 4, h: 4, clear: BLACK >>> 0 });
    f.gl.resetCounts();
    f.backend.submit(list);
    expect(f.gl.counts.drawArraysInstanced).toBe(1);
    expect(f.gl.counts.enable ?? 0).toBe(0);

    list.look = lookBits(200, 0);
    list.solid(1, 0, 1, 1, 0, 1);
    list.look = lookBits(255, 1);
    list.solid(2, 0, 1, 1, 0, 1);
    list.solid(3, 0, 1, 1, 0, 1);
    f.gl.resetCounts();
    f.backend.submit(list);
    expect(f.gl.draws.slice(-2)).toEqual([2, 2]);
    expect(f.gl.counts.enable).toBe(1);
    expect(f.gl.counts.blendFuncSeparate).toBe(2);
    // Blending and the scissor are both turned off after the runs.
    expect(f.gl.counts.disable).toBe(2);
  });
});
