/**
 * Golden scenes of the fx components (R4.3).
 *
 * Each scene of `test-scenes.ts` is brought to its compared frame and rendered through the Canvas2D backend with the
 * post passes the components hand over; the native pixels are hashed and compared with `test/golden/expected.json`.
 * The browser run (`e2e/fx.spec.ts`, Chromium, Firefox and WebKit) renders the same scenes on the WebGL2 and the Canvas2D
 * backend and requires both to equal these hashes byte for byte, so a change of look needs a deliberate update here:
 *
 *     GRIDDLE_UPDATE_GOLDEN=1 pnpm test:unit -- fx/src/golden
 */
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fakeCanvas2D } from "../../render/src/test-fakes";
import { hashPixels, loadForRender } from "../../render/src/test-scenes";
import { FX_SCENES, FX_SCENE_NAMES } from "./test-scenes";
import { loadFx, pixelsOf } from "./test-support";

const expectedUrl = new URL("../test/golden/expected.json", import.meta.url);

function render(name: string): Uint32Array {
  const s = loadFx(FX_SCENES[name]!.source);
  FX_SCENES[name]!.setup(s);
  expect(s.scene.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return pixelsOf(s);
}

if (process.env.GRIDDLE_UPDATE_GOLDEN === "1") {
  const next: Record<string, string> = {};
  for (const n of FX_SCENE_NAMES) next[n] = hashPixels(render(n));
  writeFileSync(expectedUrl, JSON.stringify(next, null, 2) + "\n");
}

const expected = JSON.parse(readFileSync(expectedUrl, "utf8")) as Record<string, string>;

describe("golden scenes of the fx components on the Canvas2D backend", () => {
  it("there are golden scenes, and each has an expected hash", () => {
    expect(FX_SCENE_NAMES).toEqual(["effects", "follow-shake", "post-stack"]);
    expect(Object.keys(expected).sort()).toEqual(FX_SCENE_NAMES);
  });

  for (const name of FX_SCENE_NAMES) {
    it(`${name}: native pixels match the golden hash`, () => {
      expect(hashPixels(render(name))).toBe(expected[name]);
    });
  }

  it("the scenes are not blank, and the effects change the picture", () => {
    for (const n of FX_SCENE_NAMES) expect(new Set(render(n)).size).toBeGreaterThan(3);
    // The same scene with nothing played: no tint, no particles, no trail.
    const s = loadFx(FX_SCENES.effects!.source);
    for (let i = 0; i < 15; i++) s.scene.advance(1 / 60);
    expect(hashPixels(pixelsOf(s))).not.toBe(hashPixels(render("effects")));
    // The shake and the follow move the view: the static scene differs.
    const f = loadFx(FX_SCENES["follow-shake"]!.source);
    for (let i = 0; i < 35; i++) f.scene.advance(1 / 60);
    expect(hashPixels(pixelsOf(f))).not.toBe(hashPixels(render("follow-shake")));
  });

  it("the post stack made of components draws what the render package's own reference passes draw", () => {
    // The render package builds the same four passes by hand (`passesOf`); the components must agree with it pixel for pixel.
    const src = FX_SCENES["post-stack"]!.source;
    const ref = loadForRender(src);
    const { backend } = fakeCanvas2D();
    ref.assets.upload(backend);
    for (let i = 0; i < 2; i++) ref.scene.advance(1 / 60);
    ref.renderer.render(backend, ref.scene, ref.passes, 1);
    const expectedPixels = new Uint32Array(96 * 64);
    backend.readNative(expectedPixels);
    expect(ref.passes).toHaveLength(4);
    expect(render("post-stack")).toEqual(expectedPixels);
  });

  it("rendering twice gives the same pixels (no state leaks between frames)", () => {
    for (const n of FX_SCENE_NAMES) {
      const s = loadFx(FX_SCENES[n]!.source);
      FX_SCENES[n]!.setup(s);
      const a = pixelsOf(s);
      const b = pixelsOf(s);
      expect(hashPixels(a)).toBe(hashPixels(b));
    }
  });

  it("the same scene set up twice gives the same pixels (seeded effects replay)", () => {
    for (const n of FX_SCENE_NAMES) expect(hashPixels(render(n))).toBe(hashPixels(render(n)));
  });
});

