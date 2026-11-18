import { describe, expect, it } from "vitest";
import { parse, print, validate } from "@griddle/lang";
import { ShelfAtlas } from "./atlas-packer";
import { LUT_WIDTH } from "./backend";
import { DrawList } from "./draw-list";
import { rasterize } from "./raster";
import { fakeWebGL2 } from "./test-fakes";
import { loadForRender } from "./test-scenes";

const W = 0xffffffff >>> 0;
const B = 0xff000000 >>> 0;

describe("clip runs in the draw list", () => {
  it("rasterize keeps only the pixels inside the clip rectangle, and a negative width turns clipping off", () => {
    const lut = new Uint32Array(LUT_WIDTH);
    lut[1] = W;
    const out = new Uint32Array(8 * 2).fill(B);
    const list = new DrawList();
    list.clip(2, 0, 3, 1);
    list.solid(0, 0, 8, 1, 0, 1);
    list.clip(0, 0, -1, -1);
    list.solid(0, 1, 8, 1, 0, 1);
    rasterize(list, new Uint8Array(1), 1, lut, out, 8, 2);
    expect([...out.subarray(0, 8)].map((c) => (c === W ? 1 : 0))).toEqual([0, 0, 1, 1, 1, 0, 0, 0]);
    expect([...out.subarray(8, 16)].every((c) => c === W)).toBe(true);
  });

  it("merges a run that starts where the last one did, skips repeats, and clear() drops them", () => {
    const list = new DrawList();
    list.clip(0, 0, 4, 4);
    list.clip(1, 1, 2, 2);
    expect(list.clipCount).toBe(1);
    list.solid(0, 0, 1, 1, 0, 1);
    list.clip(1, 1, 2, 2);
    expect(list.clipCount).toBe(1);
    list.clear();
    expect(list.clipCount).toBe(0);
  });

  it("WebGL2 draws each clip run with its scissor rectangle and turns the scissor off after", () => {
    const f = fakeWebGL2({});
    const atlas = new ShelfAtlas(8, 8);
    atlas.add(1, 1, Uint8Array.of(1));
    const lut = new Uint32Array(LUT_WIDTH);
    lut[1] = W;
    f.backend.uploadAtlas(atlas);
    f.backend.setPalette(0, lut);
    const list = new DrawList();
    list.solid(0, 0, 4, 4, 0, 1);
    list.clip(1, 1, 2, 2);
    list.solid(0, 0, 4, 4, 0, 1);
    list.clip(0, 0, -1, -1);
    list.solid(0, 0, 4, 4, 0, 1);
    f.backend.begin({ w: 4, h: 4, clear: B });
    f.gl.resetCounts();
    f.backend.submit(list);
    expect(f.gl.draws.slice(-3)).toEqual([1, 1, 1]);
    expect(f.gl.counts.scissor).toBe(1);
  });
});

const SRC = `griddle 1
palette p {
  . transparent
  k #000000
  w #ffffff
}
artboard A 16x8 bg=k {
  rect mask at 2,2 size 4x2 fill=k clip {
    rect shine at -2,0 size 10x2 fill=w
  }
  rect free at 2,5 size 4x2 fill=k {
    rect spill at -2,0 size 10x2 fill=w
  }
}
`;

describe("clip on a node: a clipping mask", () => {
  it("parses, prints and is refused on nodes without a box", () => {
    const { file, diagnostics } = parse(SRC);
    expect(diagnostics).toEqual([]);
    expect(print(file)).toContain("rect mask at 2,2 size 4x2 fill=k clip {");
    expect(validate(parse(SRC.replace("rect mask at 2,2 size 4x2 fill=k clip", "group mask clip")).file).map((d) => d.code)).toContain("grd/clip-not-allowed");
  });

  it("children of a clipping node stay inside its box; children of a plain node spill out", () => {
    const s = loadForRender(SRC);
    s.renderer.draw(s.scene);
    // Draw through the CPU reference with the renderer's own assets.
    const out = new Uint32Array(16 * 8).fill(B);
    rasterize(s.renderer.list, s.assets.atlas.data, s.assets.atlas.width, s.assets.lut, out, 16, 8);
    const row = (y: number) => [...out.subarray(y * 16, y * 16 + 16)].map((c) => (c === W ? 1 : 0)).join("");
    expect(row(2)).toBe("0011110000000000");
    expect(row(5)).toBe("1111111111000000");
  });
});
