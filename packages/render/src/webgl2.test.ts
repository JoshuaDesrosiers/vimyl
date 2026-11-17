import { describe, expect, it } from "vitest";
import { ShelfAtlas } from "./atlas-packer";
import { LUT_WIDTH, type PostPass } from "./backend";
import { DrawList } from "./draw-list";
import { DitherVignettePass, OutlinePass, PaletteLockPass, ScanlinesPass, getPostPass, registerPostPass } from "./post";
import { POST_VERT, SPRITE_FRAG, SPRITE_VERT, postFragment } from "./shaders";
import { FakeGL, Res, fakeWebGL2 } from "./test-fakes";

function setup(options = {}) {
  const f = fakeWebGL2(options);
  const atlas = new ShelfAtlas(32, 32);
  atlas.add(2, 2, Uint8Array.of(1, 2, 0, 1));
  const lut = new Uint32Array(LUT_WIDTH);
  lut.set([0, 0xff0000ff, 0xff00ff00]);
  f.backend.uploadAtlas(atlas);
  f.backend.setPalette(0, lut);
  const list = new DrawList();
  list.sprite(1, 1, 2, 2, 0, 0, 0, 0);
  list.solid(0, 0, 4, 1, 0, 1);
  list.mask(0, 2, 2, 2, 0, 0, 0, 2);
  return { ...f, atlas, lut, list };
}

const frame = (s: ReturnType<typeof setup>, passes: PostPass[] = []): void => {
  s.backend.begin({ w: 8, h: 6, clear: 0xff112233 });
  s.backend.submit(s.list);
  if (passes.length > 0) s.backend.post(passes);
  s.backend.present(4);
};

const lutTexture = (gl: FakeGL): Res => [...gl.live].find((r) => r.kind === "texture" && r.width === LUT_WIDTH && r.format === gl.RGBA8)!;
const atlasTexture = (gl: FakeGL): Res => [...gl.live].find((r) => r.kind === "texture" && r.format === gl.R8UI)!;

describe("WebGL2 backend: draw calls (R3.1)", () => {
  it("draws every quad of an artboard in ONE instanced draw call", () => {
    const s = setup();
    s.gl.resetCounts();
    frame(s);
    expect(s.gl.counts.drawArraysInstanced).toBe(1);
    expect(s.gl.draws).toEqual([3]);
    expect(s.gl.counts.drawArrays ?? 0).toBe(0);
    expect(s.gl.counts.bufferSubData).toBe(1);
  });

  it("a steady-state frame creates and deletes no GPU objects and compiles nothing", () => {
    const s = setup();
    frame(s, [new ScanlinesPass(0.2)]);
    s.gl.resetCounts();
    frame(s, [new ScanlinesPass(0.2)]);
    for (const name of Object.keys(s.gl.counts)) expect(name).not.toMatch(/^(create|delete|compile|link|shaderSource|texImage2D|bufferData)/);
    expect(s.gl.stale).toBe(0);
  });

  it("the instance buffer grows by doubling only when a frame needs more room", () => {
    const s = setup();
    frame(s);
    s.gl.resetCounts();
    frame(s);
    expect(s.gl.counts.bufferData ?? 0).toBe(0);
    const big = new DrawList();
    for (let i = 0; i < 600; i++) big.solid(i % 8, 0, 1, 1, 0, 1);
    s.backend.begin({ w: 8, h: 6, clear: 0 });
    s.backend.submit(big);
    expect(s.gl.counts.bufferData).toBe(1);
    s.gl.resetCounts();
    s.backend.submit(big);
    expect(s.gl.counts.bufferData ?? 0).toBe(0);
    expect(s.gl.draws).toEqual([600]);
  });

  it("an empty list draws nothing", () => {
    const s = setup();
    s.gl.resetCounts();
    s.backend.begin({ w: 8, h: 6, clear: 0 });
    s.backend.submit(new DrawList());
    expect(s.gl.counts.drawArraysInstanced ?? 0).toBe(0);
  });
});

describe("WebGL2 backend: textures (R2, pixel-rendering)", () => {
  it("every texture is NEAREST and CLAMP_TO_EDGE with no mipmaps", () => {
    const s = setup();
    frame(s);
    const gl = s.gl;
    expect(gl.params.length).toBeGreaterThan(0);
    for (const [pname, value] of gl.params) {
      const ok =
        ((pname === gl.TEXTURE_MIN_FILTER || pname === gl.TEXTURE_MAG_FILTER) && value === gl.NEAREST) ||
        ((pname === gl.TEXTURE_WRAP_S || pname === gl.TEXTURE_WRAP_T) && value === gl.CLAMP_TO_EDGE);
      expect(ok).toBe(true);
    }
  });

  it("the atlas is R8UI and uploaded once", () => {
    const s = setup();
    frame(s);
    const t = atlasTexture(s.gl);
    expect([t.width, t.height, t.full, t.sub]).toEqual([32, 32, 1, 0]);
  });

  it("a palette swap is exactly one texSubImage2D of one LUT row (R2.2)", () => {
    const s = setup();
    frame(s);
    const lut = lutTexture(s.gl);
    const before = lut.full;
    s.gl.resetCounts();
    s.lut[1] = 0xffff0000;
    s.backend.setPalette(0, s.lut);
    expect(s.gl.counts.texSubImage2D).toBe(1);
    expect(s.gl.counts.texImage2D ?? 0).toBe(0);
    expect(lut.lastSub).toEqual([0, 0, LUT_WIDTH, 1]);
    expect(lut.full).toBe(before);
    s.backend.setPalette(2, s.lut);
    expect(lut.lastSub).toEqual([0, 2, LUT_WIDTH, 1]);
    expect(atlasTexture(s.gl).sub).toBe(0);
  });

  it("painting one pixel is exactly one texSubImage2D of one texel (R2.3)", () => {
    const s = setup();
    frame(s);
    s.gl.resetCounts();
    s.backend.patchAtlas(1, 1, 1, 1, Uint8Array.of(2));
    expect(s.gl.counts.texSubImage2D).toBe(1);
    expect(s.gl.counts.texImage2D ?? 0).toBe(0);
    expect(atlasTexture(s.gl).lastSub).toEqual([1, 1, 1, 1]);
    expect(s.atlas.get(1, 1)).toBe(2);
  });

  it("palette rows past the LUT's height re-create only the LUT texture", () => {
    const s = setup();
    frame(s);
    s.gl.resetCounts();
    s.backend.setPalette(7, s.lut);
    expect(s.gl.counts.texImage2D).toBe(1);
    expect(lutTexture(s.gl).height).toBe(8);
    expect(atlasTexture(s.gl).full).toBe(1);
  });
});

describe("WebGL2 backend: native target and present (R3.3)", () => {
  it("renders into a native-size framebuffer and blits it at an integer scale with NEAREST", () => {
    const s = setup();
    s.backend.resize(100, 60, 1);
    s.gl.resetCounts();
    frame(s);
    expect(s.gl.blits).toHaveLength(1);
    // src 0,0,8,6 -> dst; scale 4 => 32x24 centered in 100x60: x 34..66, top 18 (canvas origin is bottom-left, so y flips)
    expect(s.gl.blits[0]!.slice(0, 8)).toEqual([0, 0, 8, 6, 34, 60 - 18, 66, 60 - 18 - 24]);
    expect(s.gl.blits[0]![9]).toBe(s.gl.NEAREST);
  });

  it("resize sets backing = round(css * dpr) and css = backing / dpr", () => {
    const s = setup();
    s.backend.resize(401, 301, 1.25);
    expect([s.canvas.width, s.canvas.height]).toEqual([501, 376]);
    expect(s.canvas.style.width).toBe(`${501 / 1.25}px`);
  });

  it("re-allocates the targets when the artboard size changes and frees the old ones", () => {
    const s = setup();
    frame(s);
    expect(s.gl.liveCount("framebuffer")).toBe(2);
    s.backend.begin({ w: 16, h: 9, clear: 0 });
    expect(s.gl.liveCount("framebuffer")).toBe(2);
    expect(s.gl.liveCount("texture")).toBe(4);
    expect(s.gl.stale).toBe(0);
  });

  it("readNative reads the native framebuffer", () => {
    const s = setup();
    frame(s);
    s.gl.resetCounts();
    s.backend.readNative(new Uint32Array(48));
    expect(s.gl.counts.readPixels).toBe(1);
  });
});

describe("WebGL2 backend: post passes (R4.1)", () => {
  const four = (): PostPass[] => [new ScanlinesPass(0.2), new DitherVignettePass(0.7, 0.6, 0xff000000), new PaletteLockPass(0), new OutlinePass(0xff112233, 0xffffffff)];

  it("runs one full-screen draw per pass, in order, and compiles each program once", () => {
    const s = setup();
    frame(s);
    const programs = s.gl.counts.createProgram!;
    s.gl.resetCounts();
    frame(s, four());
    expect(s.gl.counts.drawArrays).toBe(4);
    expect(s.gl.counts.drawArraysInstanced).toBe(1);
    expect(s.gl.counts.createProgram).toBe(4);
    s.gl.resetCounts();
    frame(s, four());
    expect(s.gl.counts.createProgram ?? 0).toBe(0);
    expect(programs).toBe(1);
  });

  it("ping-pongs: a pass never reads the texture it renders into", () => {
    const s = setup();
    frame(s);
    s.gl.log = [];
    frame(s, four());
    const draws = s.gl.log.filter((l) => l.startsWith("drawArrays("));
    expect(draws).toHaveLength(4);
    expect(s.gl.stale).toBe(0);
  });

  it("a pass that fails to compile is skipped and reported, others still run (R4.4)", () => {
    registerPostPass("BrokenPass", { glsl: "vec4 griddle_pass(ivec2 px, vec4 src) { return BROKEN_MARKER; }", cpu: () => undefined });
    const s = setup();
    frame(s);
    s.gl.failCompileWhen = "BROKEN_MARKER";
    s.gl.resetCounts();
    frame(s, [new ScanlinesPass(0.2), { name: "BrokenPass", uniforms: () => new Int32Array(0) }, new PaletteLockPass(0)]);
    expect(s.gl.counts.drawArrays).toBe(2);
    expect(s.backend.diagnostics.map((d) => d.code)).toEqual(["render/shader-compile"]);
    s.gl.resetCounts();
    frame(s, [{ name: "BrokenPass", uniforms: () => new Int32Array(0) }]);
    expect(s.gl.counts.createProgram ?? 0).toBe(0); // the failure is remembered
  });

  it("an unknown pass is skipped and reported once", () => {
    const s = setup();
    frame(s, [{ name: "Nope", uniforms: () => new Int32Array(0) }]);
    frame(s, [{ name: "Nope", uniforms: () => new Int32Array(0) }]);
    expect(s.backend.diagnostics.map((d) => d.code)).toEqual(["render/unknown-pass"]);
  });

  it("re-registering a pass recompiles only that pass", () => {
    const def = { glsl: "vec4 griddle_pass(ivec2 px, vec4 src) { return src; }", cpu: () => undefined };
    registerPostPass("Swap", def);
    const s = setup();
    const pass: PostPass = { name: "Swap", uniforms: () => new Int32Array(0) };
    frame(s, [pass, new ScanlinesPass(0.2)]);
    s.gl.resetCounts();
    registerPostPass("Swap", { ...def, glsl: def.glsl + "\n" });
    frame(s, [pass, new ScanlinesPass(0.2)]);
    expect(s.gl.counts.createProgram).toBe(1);
  });
});

describe("WebGL2 backend: context loss (R5.1)", () => {
  it("stops drawing while lost, then rebuilds every GPU resource from the retained data", () => {
    const events: string[] = [];
    const s = setup({ onContextLost: () => events.push("lost"), onContextRestored: () => events.push("restored") });
    frame(s, [new ScanlinesPass(0.2)]);
    s.backend.patchAtlas(0, 0, 1, 1, Uint8Array.of(2)); // a painted pixel must survive the loss
    s.lut[2] = 0xffabcdef;
    s.backend.setPalette(0, s.lut);

    s.gl.loseContext();
    expect(events).toEqual(["lost"]);
    expect(s.gl.lostEventsDefaultPrevented).toBe(1);
    expect(s.backend.contextLost).toBe(true);
    s.gl.resetCounts();
    frame(s, [new ScanlinesPass(0.2)]);
    s.backend.patchAtlas(1, 1, 1, 1, Uint8Array.of(1)); // edits while lost are kept for the rebuild
    s.backend.setPalette(1, s.lut);
    expect(s.gl.callsWhileLost).toBe(0);

    s.gl.restoreContext();
    expect(events).toEqual(["lost", "restored"]);
    expect(s.backend.contextLost).toBe(false);
    s.gl.resetCounts();
    frame(s, [new ScanlinesPass(0.2)]);
    expect(s.gl.draws).toEqual([3]);
    expect(s.gl.stale).toBe(0);
    expect(atlasTexture(s.gl).full).toBe(1);
    expect(atlasTexture(s.gl).width).toBe(32);
    expect(lutTexture(s.gl).full).toBe(1);
    expect(s.atlas.get(0, 0)).toBe(2);
    expect(s.atlas.get(1, 1)).toBe(1);
    expect(s.gl.counts.drawArrays).toBe(1);
  });

  it("survives repeated loss and restore", () => {
    const s = setup();
    for (let i = 0; i < 5; i++) {
      frame(s);
      s.gl.loseContext();
      s.gl.restoreContext();
    }
    s.gl.resetCounts();
    frame(s);
    expect(s.gl.draws).toEqual([3]);
    expect(s.gl.stale).toBe(0);
  });
});

describe("WebGL2 backend: dispose", () => {
  it("deletes every GPU object, gives the context back and ignores later events", () => {
    const s = setup();
    frame(s, [new ScanlinesPass(0.2), new OutlinePass(0, 0)]);
    s.backend.dispose();
    expect(s.gl.live.size).toBe(0);
    expect(s.gl.extensionLoses).toBe(1);
    s.gl.resetCounts();
    s.gl.loseContext();
    s.gl.restoreContext();
    frame(s);
    expect(Object.keys(s.gl.counts).filter((k) => k !== "isContextLost")).toEqual([]);
  });

  it("is safe to call twice", () => {
    const s = setup();
    s.backend.dispose();
    s.backend.dispose();
    expect(s.gl.extensionLoses).toBe(1);
  });
});

describe("output canvas (R5.3)", () => {
  it("is pixelated in CSS and keeps the role, label and focus the page gave it, through resize, loss and restore", () => {
    const s = setup();
    s.canvas.setAttribute("role", "img");
    s.canvas.setAttribute("aria-label", "Health bar");
    s.canvas.setAttribute("tabindex", "0");
    expect(s.canvas.style.imageRendering).toBe("pixelated");
    s.backend.resize(300, 200, 1.5);
    frame(s);
    s.gl.loseContext();
    s.gl.restoreContext();
    frame(s);
    s.backend.dispose();
    expect([...s.canvas.attributes]).toEqual([["role", "img"], ["aria-label", "Health bar"], ["tabindex", "0"]]);
  });
});

describe("shaders", () => {
  it("are GLSL ES 3.00, integer-fetched, with explicit precision", () => {
    for (const src of [SPRITE_VERT, SPRITE_FRAG, POST_VERT, postFragment("vec4 griddle_pass(ivec2 p, vec4 s) { return s; }")]) {
      expect(src.startsWith("#version 300 es\n")).toBe(true);
      expect(src).toContain("precision highp float;");
    }
    expect(SPRITE_FRAG).toContain("texelFetch(u_atlas");
    expect(SPRITE_FRAG).toContain("texelFetch(u_lut");
    expect(SPRITE_FRAG).not.toMatch(/\btexture\(/);
    expect(postFragment("X")).toContain("X\nvoid main()");
  });

  it("braces and parentheses balance in every built-in pass", () => {
    for (const name of ["Scanlines", "DitherVignette", "PaletteLock", "Outline"]) {
      const src = postFragment(getPostPass(name)!.glsl);
      for (const [open, close] of [["{", "}"], ["(", ")"]] as const) expect(src.split(open).length).toBe(src.split(close).length);
    }
  });
});