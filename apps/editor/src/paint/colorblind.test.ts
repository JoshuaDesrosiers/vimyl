import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { getPostPass, type Backend, type PostPass } from "@griddle/render";
import { tryMount } from "@griddle/runtime";
import { TestContainer, testPage } from "../../../../packages/runtime/src/test-support";
import { StageController, type ControllerDeps } from "../stage/stage-controller";
import { hudEditor } from "../test-editor";
import { ColorblindPass, VISION_MATRICES, VISION_MODES, VisionBackend, simulate, type VisionMode } from "./colorblind";

const MODES = VISION_MODES.filter((m) => m !== "none");
const pack = (r: number, g: number, b: number, a = 255): number => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
const rgb = (c: number): [number, number, number] => [c & 255, (c >>> 8) & 255, (c >>> 16) & 255];

describe("colorblind simulation (R4.4)", () => {
  it("every matrix row sums to one, so grays stay gray and white stays white", () => {
    for (const m of MODES) {
      const v = VISION_MATRICES[m];
      for (let row = 0; row < 3; row++) expect(v[row * 3]! + v[row * 3 + 1]! + v[row * 3 + 2]!).toBe(1024);
      expect(simulate(m, pack(255, 255, 255))).toBe(pack(255, 255, 255));
      expect(simulate(m, pack(0, 0, 0))).toBe(pack(0, 0, 0));
      expect(simulate(m, 0)).toBe(0);
    }
    expect(simulate("none", pack(12, 34, 56))).toBe(pack(12, 34, 56));
  });

  it("known colors: red loses its red for a protanope, and green shifts for a deuteranope", () => {
    expect(rgb(simulate("protanopia", pack(255, 0, 0)))).toEqual([145, 142, 0]);
    expect(rgb(simulate("deuteranopia", pack(255, 0, 0)))).toEqual([159, 179, 0]);
    expect(rgb(simulate("tritanopia", pack(0, 0, 255)))).toEqual([0, 145, 134]);
    // Red and green, which a red-green colorblind person confuses, end up close together.
    const red = rgb(simulate("deuteranopia", pack(255, 0, 0)));
    const green = rgb(simulate("deuteranopia", pack(0, 255, 0)));
    expect(Math.abs(red[0] - green[0]) + Math.abs(red[1] - green[1])).toBeLessThan(Math.abs(255 - 0) + Math.abs(0 - 255));
  });

  it("property: gray in, same gray out; alpha is kept; every channel stays a byte", () => {
    fc.assert(
      fc.property(fc.constantFrom(...MODES), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), (mode, g, r, gg, b, a) => {
        expect(simulate(mode, pack(g, g, g))).toBe(pack(g, g, g));
        const out = simulate(mode, pack(r, gg, b, a));
        expect(out >>> 24).toBe(a);
        for (const ch of rgb(out)) expect(ch).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it("the CPU twin of the registered pass is exactly `simulate`, for every mode", () => {
    const def = getPostPass("ColorblindSim")!;
    expect(def.glsl).toMatch(/vec4\s+griddle_pass\s*\(\s*ivec2\s+px\s*,\s*vec4\s+src\s*\)/);
    fc.assert(
      fc.property(fc.constantFrom<VisionMode>(...VISION_MODES), fc.array(fc.integer({ min: 0, max: 0xffffffff }), { minLength: 1, maxLength: 64 }), (mode, pixels) => {
        const pass = new ColorblindPass();
        pass.mode = mode;
        const src = Uint32Array.from(pixels);
        const dst = new Uint32Array(src.length);
        def.cpu(src, dst, src.length, 1, pass.uniforms(), new Uint32Array(256));
        for (let i = 0; i < src.length; i++) expect(dst[i]).toBe(simulate(mode, src[i]!));
      }),
    );
  });

  it("the pass keeps one uniform array and changes it only when the mode changes", () => {
    const pass = new ColorblindPass();
    const a = pass.uniforms();
    expect([...a.subarray(0, 9)]).toEqual([1024, 0, 0, 0, 1024, 0, 0, 0, 1024]);
    pass.mode = "tritanopia";
    const b = pass.uniforms();
    expect(b).toBe(a);
    expect([...b.subarray(0, 9)]).toEqual([...VISION_MATRICES.tritanopia]);
  });
});

describe("VisionBackend", () => {
  function fake(): { backend: Backend; calls: string[]; passes: PostPass[][] } {
    const calls: string[] = [];
    const passes: PostPass[][] = [];
    const log = (name: string) => () => void calls.push(name);
    const backend = {
      kind: "canvas2d",
      canvas: {} as HTMLCanvasElement,
      contextLost: false,
      diagnostics: [],
      uploadAtlas: log("uploadAtlas"),
      patchAtlas: log("patchAtlas"),
      setPalette: log("setPalette"),
      begin: log("begin"),
      submit: log("submit"),
      post: (p: readonly PostPass[]) => {
        calls.push("post");
        passes.push([...p]);
      },
      present: log("present"),
      readNative: log("readNative"),
      resize: log("resize"),
      dispose: log("dispose"),
    } as unknown as Backend;
    return { backend, calls, passes };
  }

  it("adds nothing with normal vision, and runs the pass just before the upscale otherwise", () => {
    const f = fake();
    const v = new VisionBackend(f.backend);
    v.begin({ w: 4, h: 4, clear: 0 });
    v.present(2);
    expect(f.calls).toEqual(["begin", "present"]);
    v.mode = "deuteranopia";
    v.present(2);
    expect(f.calls).toEqual(["begin", "present", "post", "present"]);
    expect(f.passes[0]!.map((p) => p.name)).toEqual(["ColorblindSim"]);
    expect([...f.passes[0]![0]!.uniforms().subarray(0, 9)]).toEqual([...VISION_MATRICES.deuteranopia]);
  });

  it("forwards every other member, and its reads", () => {
    const f = fake();
    const v = new VisionBackend(f.backend);
    v.uploadAtlas({} as never);
    v.patchAtlas(0, 0, 1, 1, new Uint8Array(1));
    v.setPalette(0, new Uint32Array(1));
    v.submit({} as never);
    v.post([]);
    v.readNative(new Uint32Array(1));
    v.resize(1, 1, 1);
    v.dispose();
    expect(f.calls).toEqual(["uploadAtlas", "patchAtlas", "setPalette", "submit", "post", "readNative", "resize", "dispose"]);
    expect([v.kind, v.contextLost, v.diagnostics.length]).toEqual(["canvas2d", false, 0]);
  });
});

describe("the stage preview", () => {
  it("recolors the stage on the real Canvas2D backend, switches off again, and survives a rebuild", async () => {
    const h = hudEditor();
    const t = testPage({ webgl2: false });
    const deps: ControllerDeps = {
      createSurface: () => new TestContainer(t.doc, 480, 320) as unknown as HTMLElement,
      attach: () => undefined,
      detach: () => undefined,
      mount: vi.fn(tryMount),
      mountOptions: { ...t.options(), a11y: false },
      schedule: (fn) => queueMicrotask(fn),
    };
    const stage = new StageController(h.editor, deps);
    const stop = stage.start();
    stage.model.setViewport(800, 500, 1);
    stage.model.fx.value = false;
    await stage.idle();
    const read = (x: number, y: number): number => {
      const p = stage.host.player!;
      const out = new Uint32Array(p.scene.width * p.scene.height);
      p.backend.readNative(out);
      return out[y * p.scene.width + x]!;
    };
    // (12, 47) is the ghost's red cheek, (13, 45) its white body.
    const red = read(12, 47);
    expect(red).toBe(0xff533eb1);
    stage.model.vision.value = "deuteranopia";
    // The simulation loads when a mode is first chosen: the stage rebuilds once with the wrapper, then switching modes is a redraw.
    await stage.idle();
    expect(read(12, 47)).toBe(simulate("deuteranopia", red));
    expect(read(12, 47)).not.toBe(red);
    expect(read(13, 45)).toBe(0xfff4f4f4);
    // The document is untouched: it is a view, not an edit.
    expect(h.project.activeDoc.value!.dirty.value).toBe(false);
    // A rebuild (a structural edit) keeps the mode.
    h.project.activeDoc.value!.run("Remove the moon", [{ t: "removeNode", node: { owner: "Hud", id: "moon" } }]);
    await stage.idle();
    expect(read(12, 47)).toBe(simulate("deuteranopia", red));
    stage.model.vision.value = "none";
    expect(read(12, 47)).toBe(red);
    stage.model.vision.value = "tritanopia";
    expect(read(12, 47)).toBe(simulate("tritanopia", red));
    stop();
  });
});
