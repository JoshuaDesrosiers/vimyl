import { describe, expect, it } from "vitest";
import { ShelfAtlas } from "./atlas-packer";
import { LUT_WIDTH, type PostPass } from "./backend";
import { DrawList } from "./draw-list";
import { registerPostPass } from "./post";
import { fakeCanvas2D } from "./test-fakes";

const RED = 0xff0000ff;
const GREEN = 0xff00ff00;
const BLUE = 0xffff0000;

function fixture() {
  const f = fakeCanvas2D();
  const atlas = new ShelfAtlas(16, 16);
  atlas.add(2, 2, Uint8Array.of(1, 2, 0, 1));
  const lut = new Uint32Array(LUT_WIDTH);
  lut.set([0, RED, GREEN]);
  f.backend.uploadAtlas(atlas);
  f.backend.setPalette(0, lut);
  const list = new DrawList();
  list.sprite(1, 1, 2, 2, 0, 0, 0, 0);
  return { ...f, atlas, lut, list };
}

const read = (b: { readNative(o: Uint32Array): void }, w: number, h: number): Uint32Array => {
  const out = new Uint32Array(w * h);
  b.readNative(out);
  return out;
};

describe("Canvas2D backend (R1.2)", () => {
  it("begins with the clear color, draws the list and reads back the native pixels", () => {
    const { backend, list } = fixture();
    backend.begin({ w: 4, h: 4, clear: BLUE });
    backend.submit(list);
    const px = read(backend, 4, 4);
    expect(px[0]).toBe(BLUE);
    expect(Array.from(px.subarray(5, 7))).toEqual([RED, GREEN]);
    expect(Array.from(px.subarray(9, 11))).toEqual([BLUE, RED]);
  });

  it("presents at an integer scale, centered on whole pixels, with smoothing off", () => {
    const { backend, canvas, ctx, list } = fixture();
    backend.resize(100, 50, 1);
    expect([canvas.width, canvas.height]).toEqual([100, 50]);
    backend.begin({ w: 4, h: 4, clear: 0 });
    backend.submit(list);
    backend.present(10);
    expect(ctx.clears).toBe(1);
    // drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh)
    expect(ctx.draws[0]).toEqual([0, 0, 4, 4, 30, 5, 40, 40]);
    expect(ctx.smoothingAtDraw).toEqual([false]);
  });

  it("resize sets backing = round(css * dpr), css = backing / dpr, and turns smoothing off again (R5.2)", () => {
    const { backend, canvas, ctx } = fixture();
    backend.resize(401, 301, 1.5);
    expect([canvas.width, canvas.height]).toEqual([602, 452]);
    expect(canvas.style.width).toBe(`${602 / 1.5}px`);
    expect(ctx.imageSmoothingEnabled).toBe(false);
    canvas.width = 5; // a browser resets 2D state on any resize
    expect(ctx.imageSmoothingEnabled).toBe(true);
    backend.resize(10, 10, 1);
    expect(ctx.imageSmoothingEnabled).toBe(false);
  });

  it("restores smoothing=false after a context restore and reports it", () => {
    let restored = 0;
    const { ctx, canvas } = fakeCanvas2DWith(() => restored++);
    ctx.resetState();
    canvas.dispatchEvent(new Event("contextrestored"));
    expect(ctx.imageSmoothingEnabled).toBe(false);
    expect(restored).toBe(1);
  });

  it("a palette swap shows on the next frame without touching the atlas (R2.2)", () => {
    const { backend, atlas, lut, list } = fixture();
    const before = atlas.data.slice();
    backend.begin({ w: 4, h: 4, clear: 0 });
    backend.submit(list);
    expect(read(backend, 4, 4)[5]).toBe(RED);
    lut[1] = BLUE;
    backend.setPalette(0, lut);
    backend.begin({ w: 4, h: 4, clear: 0 });
    backend.submit(list);
    expect(read(backend, 4, 4)[5]).toBe(BLUE);
    expect(atlas.data).toEqual(before);
  });

  it("a patched texel shows on the next frame (R2.3)", () => {
    const { backend, list } = fixture();
    backend.patchAtlas(0, 0, 1, 1, Uint8Array.of(2));
    backend.begin({ w: 4, h: 4, clear: 0 });
    backend.submit(list);
    expect(read(backend, 4, 4)[5]).toBe(GREEN);
  });

  it("palette rows beyond the first grow the LUT", () => {
    const { backend } = fixture();
    const row = new Uint32Array(LUT_WIDTH);
    row[1] = BLUE;
    backend.setPalette(9, row);
    const list = new DrawList();
    list.solid(0, 0, 2, 2, 9, 1);
    backend.begin({ w: 2, h: 2, clear: 0 });
    backend.submit(list);
    expect(read(backend, 2, 2)[3]).toBe(BLUE);
  });

  it("runs post passes in order, ping-ponging two buffers, with zero-padded uniforms", () => {
    const trace: string[] = [];
    registerPostPass("TestAdd", {
      glsl: "vec4 griddle_pass(ivec2 px, vec4 src) { return src; }",
      cpu(src, dst, _w, _h, u) {
        trace.push(`add${u[0]}:${u[1]}:${u[31]}`);
        for (let i = 0; i < src.length; i++) dst[i] = (src[i]! + u[0]!) >>> 0;
      },
    });
    registerPostPass("TestDouble", {
      glsl: "vec4 griddle_pass(ivec2 px, vec4 src) { return src; }",
      cpu(src, dst) {
        trace.push("double");
        for (let i = 0; i < src.length; i++) dst[i] = (src[i]! * 2) >>> 0;
      },
    });
    const add = (n: number): PostPass => ({ name: "TestAdd", uniforms: () => Int32Array.of(n) });
    const { backend } = fixture();
    backend.begin({ w: 2, h: 2, clear: 3 });
    backend.post([add(1), { name: "TestDouble", uniforms: () => new Int32Array(0) }, add(10)]);
    expect(trace).toEqual(["add1:0:0", "double", "add10:0:0"]);
    expect(Array.from(read(backend, 2, 2))).toEqual([18, 18, 18, 18]);
  });

  it("skips an unknown pass once and says so", () => {
    const { backend } = fixture();
    backend.begin({ w: 2, h: 2, clear: 5 });
    const ghost: PostPass = { name: "NoSuchPass", uniforms: () => new Int32Array(0) };
    backend.post([ghost]);
    backend.post([ghost]);
    expect(read(backend, 2, 2)[0]).toBe(5);
    expect(backend.diagnostics.map((d) => d.code)).toEqual(["render/unknown-pass"]);
  });

  it("changes size between frames", () => {
    const { backend, list } = fixture();
    backend.begin({ w: 4, h: 4, clear: 0 });
    backend.begin({ w: 8, h: 2, clear: BLUE });
    backend.submit(list);
    expect(read(backend, 8, 2)[0]).toBe(BLUE);
  });

  it("is pixelated in CSS and leaves the role, label and focus attributes alone (R5.3)", () => {
    const { backend, canvas } = fixture();
    canvas.setAttribute("role", "application");
    canvas.setAttribute("aria-label", "Platformer");
    canvas.setAttribute("tabindex", "0");
    backend.resize(120, 80, 2);
    backend.begin({ w: 4, h: 4, clear: 0 });
    backend.present(3);
    backend.dispose();
    expect(canvas.style.imageRendering).toBe("pixelated");
    expect([...canvas.attributes]).toEqual([["role", "application"], ["aria-label", "Platformer"], ["tabindex", "0"]]);
  });

  it("dispose stops reacting to events and drawing", () => {
    let restored = 0;
    const { backend, canvas, list } = fakeCanvas2DWith(() => restored++);
    backend.dispose();
    canvas.dispatchEvent(new Event("contextrestored"));
    expect(restored).toBe(0);
    backend.begin({ w: 2, h: 2, clear: 0 });
    backend.submit(list);
  });
});

function fakeCanvas2DWith(onContextRestored: () => void) {
  const f = fakeCanvas2D({ onContextRestored });
  return { ...f, list: new DrawList() };
}
