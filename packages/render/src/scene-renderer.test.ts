import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Backend, FrameTarget, PostPass } from "./backend";
import { FLAG, STRIDE, type DrawList } from "./draw-list";
import { fakeCanvas2D } from "./test-fakes";
import { loadForRender, type LoadedScene } from "./test-scenes";

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8");
const hud = (): LoadedScene => loadForRender(read("../../../examples/hud.grd"));
const golden = (name: string): LoadedScene => loadForRender(read(`../test/golden/${name}.grd`));

/** Instances as arrays `[x, y, w, h, u, v, uw, vh, slot, flags]`. */
function instances(list: DrawList): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < list.count; i++) out.push(Array.from(list.data.subarray(i * STRIDE, i * STRIDE + STRIDE)));
  return out;
}

describe("SceneRenderer: layout rules", () => {
  it("builds the HUD with no diagnostics from the renderer's side", () => {
    expect(hud().diagnostics.filter((d) => d.code.startsWith("render/"))).toEqual([]);
  });

  it("draws in tree order: floor, moon, ghost, dialog (9 pieces), hp label, bar, fill, score", () => {
    const s = hud();
    s.renderer.draw(s.scene);
    const list = instances(s.renderer.list);
    // floor: rect at 0,54 size 96x10 fill s => solid, palette index of 's' is 2
    expect(list[0]).toEqual([0, 54, 96, 10, 0, 0, 1, 1, 0, FLAG.SOLID | (2 << 8)]);
    const moon = s.assets.sprite("moon")!;
    // (the idle_float timeline drives moon.y, so only x and the size are fixed)
    expect([list[1]![0], list[1]![2], list[1]![3]]).toEqual([6, 7, 7]);
    expect(list[1]![4]).toBe(moon.frames[0]);
    const ghost = s.assets.sprite("ghost")!;
    expect(list[2]).toEqual([10, 42, 12, 12, ghost.frames[0]!, ghost.frames[1]!, 12, 12, 0, 0]);
  });

  it("rounds positions to whole pixels, parents first", () => {
    const s = hud();
    const ghost = s.scene.find("ghost")!;
    ghost.x = 10.6;
    ghost.y = 42.4;
    s.renderer.draw(s.scene);
    expect(instances(s.renderer.list)[2]!.slice(0, 2)).toEqual([11, 42]);
  });

  it("picks the animation frame, wrapping any value into range", () => {
    const s = hud();
    const g = s.assets.sprite("ghost")!;
    const ghost = s.scene.find("ghost")!;
    for (const [frame, expected] of [[1, 1], [2, 0], [-1, 1], [3.9, 1], [Number.NaN, 0]] as const) {
      ghost.frame = frame;
      s.renderer.draw(s.scene);
      expect(instances(s.renderer.list)[2]!.slice(4, 6)).toEqual([g.frames[expected * 2], g.frames[expected * 2 + 1]]);
    }
  });

  it("skips invisible, inactive and pooled nodes together with their subtrees", () => {
    const s = golden("sprites");
    s.renderer.draw(s.scene);
    const all = s.renderer.list.count;
    const gem = s.scene.find("gem_in")!;
    gem.visible = false; // hides its own child gem_in2 as well
    s.renderer.draw(s.scene);
    expect(s.renderer.list.count).toBe(all - 2);
    gem.visible = true;
    s.scene.find("moth_in")!.active = false;
    s.renderer.draw(s.scene);
    expect(s.renderer.list.count).toBe(all - 3);
  });

  it("scrolls with the camera node, in whole pixels", () => {
    const s = golden("sprites");
    s.renderer.draw(s.scene);
    const before = instances(s.renderer.list)[0]!;
    s.scene.camera.x = 3.4;
    s.scene.camera.y = -2;
    s.renderer.draw(s.scene);
    const after = instances(s.renderer.list)[0]!;
    expect([after[0], after[1]]).toEqual([before[0]! - 3, before[1]! + 2]);
  });

  it("lays text out inside its nine-slice parent: centered horizontally and vertically (HUD message)", () => {
    const s = hud();
    s.renderer.draw(s.scene);
    const glyphs = instances(s.renderer.list).filter((i) => (i[9]! & FLAG.MASK) !== 0 && i[2] === 3 && i[3] === 5);
    // "BOO!" is 4 glyphs, 15 px wide, in the 62x20 dialog at 28,6 => x = 28 + floor(47/2) = 51, y = 6 + floor(15/2) = 13
    const message = glyphs.filter((g) => g[1] === 13);
    expect(message.map((g) => g[0])).toEqual([51, 55, 59, 63]);
    // color=y: palette index of 'y' is 8
    expect(message[0]![9]).toBe(FLAG.MASK | (8 << 8));
  });

  it("skips spaces and draws a glyph per character; unknown color falls back to the brightest", () => {
    const s = golden("text-progress");
    s.renderer.draw(s.scene);
    const noColor = instances(s.renderer.list).filter((i) => i[1] === 37 && (i[9]! & FLAG.MASK) !== 0);
    expect(noColor).toHaveLength(7); // "NO COLOR" minus the space
    expect(noColor[0]![9]).toBe(FLAG.MASK | ((s.assets.defaultColor & 255) << 8));
  });

  it("aligns text by its anchor when there is no sized parent", () => {
    const s = golden("text-progress");
    s.renderer.draw(s.scene);
    const row = (y: number): number[] => instances(s.renderer.list).filter((i) => i[1] === y && (i[9]! & FLAG.MASK) !== 0).map((i) => i[0]!);
    expect(row(2)[0]).toBe(2); // left
    expect(row(23)[0]).toBe(48 - Math.floor((6 * 4 - 1) / 2)); // "CENTER"
    expect(row(30).at(-1)! + 3).toBe(94); // right edge of "RIGHT"
  });

  it("stretches a progress fill over `value` of the inside of its nine-slice parent (HUD hp bar)", () => {
    const s = hud();
    s.renderer.draw(s.scene);
    const fill = s.assets.sprite("fill")!;
    const bar = instances(s.renderer.list).find((i) => i[4] === fill.frames[0] && i[5] === fill.frames[1] && i[6] === 1 && i[7] === 2)!;
    // bar at 38,32 size 52x6, insets 2 => inside 40,34 48x2; hp 72% of 48 = 34.56 => 35
    expect(bar.slice(0, 4)).toEqual([40, 34, 35, 2]);
  });

  it("a progress at 0 draws nothing, and one at 0.5 draws half", () => {
    const s = golden("text-progress");
    const fill = s.assets.sprite("fill")!;
    const widths = (): number[] => instances(s.renderer.list).filter((i) => i[4] === fill.frames[0] && i[5] === fill.frames[1]).map((i) => i[2]!);
    s.renderer.draw(s.scene);
    expect(widths()).toEqual([26, 13]);
    s.scene.find("half")!.value = 0;
    s.renderer.draw(s.scene);
    expect(widths()).toEqual([26]);
  });

  it("the fill timeline's `sprite` change draws the other sprite", () => {
    const s = hud();
    s.scene.find("hp_fill")!.sprite = "fill_low";
    s.renderer.draw(s.scene);
    const low = s.assets.sprite("fill_low")!;
    expect(instances(s.renderer.list).some((i) => i[4] === low.frames[0] && i[5] === low.frames[1] && i[0] === 40)).toBe(true);
  });
});

describe("SceneRenderer: nine-slice cache (R3.2)", () => {
  it("expands a nine-slice once per size, not per frame", () => {
    const s = golden("nineslice");
    s.renderer.draw(s.scene);
    const first = s.renderer.sliceExpansions;
    expect(first).toBe(10);
    for (let i = 0; i < 50; i++) s.renderer.draw(s.scene);
    expect(s.renderer.sliceExpansions).toBe(first);
    s.scene.find("p_big")!.width = 40;
    s.renderer.draw(s.scene);
    expect(s.renderer.sliceExpansions).toBe(first + 1);
    s.renderer.invalidate();
    s.renderer.draw(s.scene);
    expect(s.renderer.sliceExpansions).toBe(first + 11);
  });

  it("draws 9 pieces for a panel (corners 1:1) and flags tile mode", () => {
    const s = golden("nineslice");
    s.renderer.draw(s.scene);
    const all = instances(s.renderer.list);
    const big = all.slice(0, 9); // p_big, 31x17 at 2,2
    expect(big.map((i) => i[2]! * i[3]!).reduce((a, b) => a + b, 0)).toBe(31 * 17);
    const corner = big.find((i) => i[0] === 2 && i[1] === 2)!;
    expect([corner[2], corner[3], corner[6], corner[7], corner[9]]).toEqual([2, 2, 2, 2, 0]);
    const tiled = all.filter((i) => (i[9]! & FLAG.TILE_X) !== 0);
    expect(tiled.length).toBeGreaterThan(0);
    expect(tiled.every((i) => (i[9]! & FLAG.TILE_Y) !== 0)).toBe(true);
  });
});

describe("SceneRenderer.render", () => {
  it("drives a backend: begin(target) -> submit(list) -> post -> present(scale)", () => {
    const s = hud();
    const calls: string[] = [];
    let target: FrameTarget | null = null;
    const backend = {
      begin: (t: FrameTarget) => {
        calls.push("begin");
        target = { ...t };
      },
      submit: (l: DrawList) => calls.push(`submit:${l.count > 0}`),
      post: (p: readonly PostPass[]) => calls.push(`post:${p.length}`),
      present: (scale: number) => calls.push(`present:${scale}`),
    } as unknown as Backend;
    s.renderer.render(backend, s.scene, s.passes, 5);
    expect(calls).toEqual(["begin", "submit:true", `post:${s.passes.length}`, "present:5"]);
    expect(target).toEqual({ w: 96, h: 64, clear: s.assets.backgroundOf("Hud") });
  });

  it("skips the post call when there are no passes", () => {
    const s = golden("sprites");
    const calls: string[] = [];
    const backend = { begin: () => calls.push("b"), submit: () => calls.push("s"), post: () => calls.push("p"), present: () => calls.push("v") } as unknown as Backend;
    s.renderer.render(backend, s.scene, [], 1);
    expect(calls).toEqual(["b", "s", "v"]);
  });

  it("produces the expected pixels on the Canvas2D backend", () => {
    const s = hud();
    const { backend } = fakeCanvas2D();
    s.assets.upload(backend);
    s.renderer.render(backend, s.scene, [], 1);
    const px = new Uint32Array(96 * 64);
    backend.readNative(px);
    const color = (ch: string): number => s.assets.lutRow(0)[s.assets.colorOf(ch.charCodeAt(0)) & 255]!;
    expect(px[0]).toBe(color("k")); // background
    expect(px[60 * 96 + 5]).toBe(color("s")); // floor
    expect(px[42 * 96 + 14]).toBe(color("k")); // ghost outline row 0, x = 4 of "....kkkk...."
    expect(px[44 * 96 + 14]).toBe(color("w"));
  });
});
