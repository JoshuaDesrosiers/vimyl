/**
 * Golden scenes (R1.3), Node side.
 *
 * Every `packages/render/test/golden/*.grd` scene renders through the whole pipeline on the
 * Canvas2D backend and its native-resolution pixels are hashed. `test/golden/expected.json`
 * holds the hashes. The browser run (`e2e/golden.spec.ts`, Chromium, Firefox and WebKit) renders
 * the same scenes on the WebGL2 and the Canvas2D backend and requires both to equal these hashes
 * byte for byte, so a change of look needs a deliberate update here:
 *
 *     GRIDDLE_UPDATE_GOLDEN=1 pnpm test -- golden
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fakeCanvas2D } from "./test-fakes";
import { hashPixels, loadForRender } from "./test-scenes";

const dir = new URL("../test/golden/", import.meta.url);
const names = readdirSync(dir)
  .filter((f) => f.endsWith(".grd"))
  .map((f) => f.slice(0, -4))
  .sort();

function render(name: string, passes: boolean): { pixels: Uint32Array; w: number; h: number } {
  const s = loadForRender(readFileSync(new URL(`${name}.grd`, dir), "utf8"));
  const { backend } = fakeCanvas2D();
  s.assets.upload(backend);
  s.renderer.render(backend, s.scene, passes ? s.passes : [], 1);
  const pixels = new Uint32Array(s.scene.width * s.scene.height);
  backend.readNative(pixels);
  return { pixels, w: s.scene.width, h: s.scene.height };
}

const expectedUrl = new URL("expected.json", dir);

if (process.env.GRIDDLE_UPDATE_GOLDEN === "1") {
  const next: Record<string, string> = {};
  for (const n of names) next[n] = hashPixels(render(n, true).pixels);
  writeFileSync(expectedUrl, JSON.stringify(next, null, 2) + "\n");
}

const expected = JSON.parse(readFileSync(expectedUrl, "utf8")) as Record<string, string>;

describe("golden scenes on the Canvas2D backend", () => {
  it("there are golden scenes, and each has an expected hash", () => {
    expect(names).toEqual(["nineslice", "post", "sprites", "text-progress", "text-sizes"]);
    expect(Object.keys(expected).sort()).toEqual(names);
  });

  for (const name of names) {
    it(`${name}: native pixels match the golden hash`, () => {
      expect(hashPixels(render(name, true).pixels)).toBe(expected[name]);
    });
  }

  it("the scenes are not blank: each draws many distinct pixels, and post passes change the post scene", () => {
    for (const n of names) {
      const { pixels } = render(n, true);
      expect(new Set(pixels).size).toBeGreaterThan(3);
    }
    expect(hashPixels(render("post", true).pixels)).not.toBe(hashPixels(render("post", false).pixels));
  });

  it("rendering twice gives the same pixels (no state leaks between frames)", () => {
    for (const n of names) {
      const s = loadForRender(readFileSync(new URL(`${n}.grd`, dir), "utf8"));
      const { backend } = fakeCanvas2D();
      s.assets.upload(backend);
      const px = new Uint32Array(s.scene.width * s.scene.height);
      const hashes: string[] = [];
      for (let i = 0; i < 3; i++) {
        s.renderer.render(backend, s.scene, s.passes, 1);
        backend.readNative(px);
        hashes.push(hashPixels(px));
      }
      expect(new Set(hashes).size).toBe(1);
    }
  });
});
