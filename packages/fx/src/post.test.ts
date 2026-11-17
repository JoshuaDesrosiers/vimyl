import { describe, expect, it } from "vitest";
import { DitherVignettePass, OutlinePass, PaletteLockPass, ScanlinesPass } from "@griddle/render";
import { fakeWebGL2 } from "../../render/src/test-fakes";
import { DitherVignette } from "./dither-vignette";
import { Outline } from "./outline";
import { PaletteLock } from "./palette-lock";
import { Scanlines } from "./scanlines";
import { frames, loadFx, names, PALETTE, pixelsOf, type Loaded } from "./test-support";

const SRC = (post: string): string => `griddle 1
${PALETTE}palette dusk {
  .  transparent
  a  #2b1b3d
  b  #6b3f7a
  d  #c4789a
  e  #ffe0a3
}
artboard A 96x64 bg=k {
  camera main { Camera { }
${post}
  }
  rect floor at 0,52 size 96x12 fill=s
  sprite gem at 40,30
}
`;
const STACK = `    Scanlines { strength: 0.25 }\n    DitherVignette { radius: 0.7  softness: 0.6 }\n    PaletteLock { palette: dusk }\n    Outline { color: p }`;
const camera = (s: Loaded) => s.scene.camera;
const comp = <T,>(s: Loaded, type: new () => T): T => camera(s).components.find((c) => c instanceof type) as T;

describe("post effects on a camera (R4.1, R4.2)", () => {
  it("the camera hands the backend its enabled post effects, in component order", () => {
    const s = loadFx(SRC(STACK));
    expect(names(s.fx.passes())).toEqual(["Scanlines", "DitherVignette", "PaletteLock", "Outline"]);
    const t = loadFx(SRC(`    Outline { color: p }\n    PaletteLock { }\n    Scanlines { }`));
    expect(names(t.fx.passes())).toEqual(["Outline", "PaletteLock", "Scanlines"]);
  });

  it("the passes are the render package's, filled from the component fields every frame", () => {
    const s = loadFx(SRC(STACK));
    const [scan, dither, lock, outline] = s.fx.passes() as [ScanlinesPass, DitherVignettePass, PaletteLockPass, OutlinePass];
    expect(scan).toBeInstanceOf(ScanlinesPass);
    expect(scan.uniforms()[0]).toBe(192); // 256 - 0.25 * 256
    comp(s, Scanlines).strength = 0.5;
    s.fx.passes();
    expect(scan.uniforms()[0]).toBe(128);
    expect(dither.radius).toBe(0.7);
    comp(s, DitherVignette).radius = 1;
    s.fx.passes();
    expect(dither.radius).toBe(1);
    expect(dither.color).toBe(s.assets.darkest);
    expect(lock.slot).toBe(s.assets.paletteSlot("dusk"));
    comp(s, PaletteLock).palette = "artboard";
    s.fx.passes();
    expect(lock.slot).toBe(0);
    // Outline: the ink is the palette color of `p`, the background the frame's clear color.
    const c = s.fx.color("p".charCodeAt(0));
    expect(outline.color).toBe(s.assets.lutRow(c >> 8)[c & 255]);
    expect(outline.background).toBe(s.renderer.background);
    expect(outline.background).not.toBe(0);
  });

  it("the array is reused, and a field edit is picked up by the next frame's picture", () => {
    const s = loadFx(SRC(`    Scanlines { strength: 0 }`));
    frames(s);
    const a = s.fx.passes();
    expect(s.fx.passes()).toBe(a);
    const plain = pixelsOf(s);
    comp(s, Scanlines).strength = 1;
    const dark = pixelsOf(s);
    expect(dark).not.toEqual(plain);
    // Every odd row is black now (alpha kept).
    for (let x = 0; x < 96; x++) expect(dark[1 * 96 + x]! & 0x00ffffff).toBe(0);
    expect(dark.slice(0, 96)).toEqual(plain.slice(0, 96));
  });

  it("an effect that is disabled leaves the list; enabling it puts it back in its place", () => {
    const s = loadFx(SRC(STACK));
    comp(s, DitherVignette).enabled = false;
    expect(names(s.fx.passes())).toEqual(["Scanlines", "PaletteLock", "Outline"]);
    comp(s, DitherVignette).enabled = true;
    expect(names(s.fx.passes())).toEqual(["Scanlines", "DitherVignette", "PaletteLock", "Outline"]);
  });

  it("a `disabled` effect in the file is off from the start", () => {
    const s = loadFx(SRC(`    Scanlines disabled { }\n    Outline { }`));
    expect(names(s.fx.passes())).toEqual(["Outline"]);
  });

  it("effects on other nodes are not part of the camera's stack, and nothing is collected without assets", () => {
    const s = loadFx(`artboard A 96x64 bg=k {\n  camera main { Camera { } }\n  group other { Scanlines { } }\n}\n`);
    expect(s.fx.passes()).toEqual([]);
    const t = loadFx(SRC(STACK));
    t.fx.useAssets(null);
    expect(t.fx.passes()).toEqual([]);
  });

  it("disabling an effect removes only its pass: no other shader is compiled again (R4.4)", () => {
    const s = loadFx(SRC(STACK));
    const { backend, gl } = fakeWebGL2();
    s.assets.upload(backend);
    s.renderer.render(backend, s.scene, s.fx.passes(), 1);
    const programs = gl.counts.createProgram!;
    expect(programs).toBe(5); // sprites + 4 passes
    const draws = gl.counts.drawArraysInstanced ?? 0;
    const before = gl.counts.drawArrays ?? 0;
    comp(s, Outline).enabled = false;
    s.renderer.render(backend, s.scene, s.fx.passes(), 1);
    expect(gl.counts.createProgram).toBe(programs); // nothing compiled again
    expect(gl.counts.drawArrays! - before).toBe(3); // three full-screen passes this time
    expect(gl.counts.drawArraysInstanced ?? 0).toBe(draws + 1);
    // And the pass comes back without a compile either.
    comp(s, Outline).enabled = true;
    s.renderer.render(backend, s.scene, s.fx.passes(), 1);
    expect(gl.counts.createProgram).toBe(programs);
  });
});

describe("what each post effect does to the picture (R4.2)", () => {
  const flat = (post: string): Uint32Array => pixelsOf(loadFx(SRC(post)));

  it("Scanlines darkens odd rows only", () => {
    const plain = flat("");
    const lined = flat(`    Scanlines { strength: 0.5 }`);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 96; x += 7) {
        const i = y * 96 + x;
        if (y % 2 === 0) expect(lined[i]).toBe(plain[i]);
        else expect((lined[i]! & 255) <= (plain[i]! & 255)).toBe(true);
      }
    }
  });

  it("DitherVignette leaves the center alone and fades the corners to the darkest color", () => {
    const plain = flat("");
    const v = flat(`    DitherVignette { radius: 0.5  softness: 0.1 }`);
    const dark = loadFx(SRC("")).assets.darkest;
    expect(v[32 * 96 + 48]).toBe(plain[32 * 96 + 48]);
    expect(v[0]).toBe(dark);
    expect(v[63 * 96 + 95]).toBe(dark);
  });

  it("PaletteLock leaves only colors of the palette it locks to", () => {
    const s = loadFx(SRC(`    PaletteLock { palette: dusk }`));
    const px = pixelsOf(s);
    const row = s.assets.lutRow(s.assets.paletteSlot("dusk"));
    const allowed = new Set<number>();
    for (let i = 1; i < 256 && row[i]! >>> 24 !== 0; i++) allowed.add(row[i]!);
    for (const p of px) expect(allowed.has(p)).toBe(true);
  });

  it("PaletteLock follows a palette preset, because it reads the LUT row", () => {
    const s = loadFx(SRC(`    PaletteLock { palette: dusk }`));
    const before = pixelsOf(s);
    s.assets.recolor(s.backend, "dusk", { a: "#000000", b: "#ff0000", d: "#00ff00", e: "#0000ff" });
    const after = pixelsOf(s);
    expect(after).not.toEqual(before);
    const row = s.assets.lutRow(s.assets.paletteSlot("dusk"));
    const allowed = new Set([row[1], row[2], row[3], row[4]]);
    for (const p of after) expect(allowed.has(p)).toBe(true);
  });

  it("Outline draws a 1 px border in its color around non-background pixels", () => {
    const s = loadFx(SRC(`    Outline { color: c }`));
    const px = pixelsOf(s);
    const c = s.fx.color("c".charCodeAt(0));
    const cyan = s.assets.lutRow(c >> 8)[c & 255];
    const bg = s.renderer.background;
    // Just above the floor (rows 0..51 are background): the outline sits on row 51.
    expect(px[51 * 96 + 10]).toBe(cyan);
    expect(px[50 * 96 + 10]).toBe(bg);
    // Around the 5x5 gem at 40,30: a ring from 39..45, 29..35.
    expect(px[29 * 96 + 42]).toBe(cyan);
    expect(px[32 * 96 + 39]).toBe(cyan);
    expect(px[28 * 96 + 42]).toBe(bg);
  });
});

describe("diagnostics", () => {
  it("an unknown palette name is reported once, and the lock uses the first palette", () => {
    const s = loadFx(SRC(`    PaletteLock { palette: swamp }`));
    for (let i = 0; i < 3; i++) s.fx.passes();
    const found = s.scene.diagnostics.filter((d) => d.code === "fx/unknown-palette");
    expect(found).toHaveLength(1);
    expect(found[0]!.component).toBe("PaletteLock");
    expect((s.fx.passes()[0] as PaletteLockPass).slot).toBe(0);
    comp(s, PaletteLock).palette = "dusk";
    expect((s.fx.passes()[0] as PaletteLockPass).slot).toBe(s.assets.paletteSlot("dusk"));
  });

  it("an outline color no palette defines is reported once and draws white", () => {
    const s = loadFx(SRC(`    Outline { color: q }`));
    for (let i = 0; i < 3; i++) s.fx.passes();
    expect(s.scene.diagnostics.filter((d) => d.code === "fx/unknown-color")).toHaveLength(1);
    expect((s.fx.passes()[0] as OutlinePass).color).toBe(0xffffffff);
    void comp(s, Outline);
  });
});

