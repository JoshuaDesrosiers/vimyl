import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fpsOf, importFile, kindOf, snakeName, tagSequence, tagTimeline } from "./import-core";
import { encodeAseprite, encodePng, rgbaOf } from "./test-files";
import type { ImportRequest, PaletteSpec } from "./types";

const SWEETIE: PaletteSpec = {
  name: "sweetie",
  entries: [
    { char: ".", color: "transparent" },
    { char: "k", color: "#1a1c2c" },
    { char: "w", color: "#f4f4f4" },
    { char: "r", color: "#b13e53" },
  ],
};

const K = [0x1a, 0x1c, 0x2c, 255];
const W = [0xf4, 0xf4, 0xf4, 255];
const R = [0xb1, 0x3e, 0x53, 255];
const CLEAR = [0, 0, 0, 0];

const req = (name: string, bytes: Uint8Array, palette: ImportRequest["options"]["palette"] = "auto", active: PaletteSpec | null = SWEETIE): ImportRequest => ({ name, bytes, options: { palette }, active });

/** A PNG of `n` distinct colors, `n` pixels wide. */
function manyColors(n: number): Uint8Array {
  const px = Uint8Array.from(Array.from({ length: n }, (_, i) => [(i * 37) & 255, (i * 91) & 255, (i * 13 + 7) & 255, 255]).flat());
  return encodePng(n, 1, px);
}

describe("naming", () => {
  it("makes snake_case names from file and layer names", () => {
    expect(snakeName("Ghost Idle.png")).toBe("ghost_idle");
    expect(snakeName("assets/Hero-Walk.aseprite")).toBe("hero_walk");
    expect(snakeName("ghostSprite.png")).toBe("ghost_sprite");
    expect(snakeName("3d.png")).toBe("sprite_3d");
    expect(snakeName("...png")).toBe("sprite");
    expect(snakeName("Layer 1", "layer")).toBe("layer_1");
  });

  it("property: the name is always a valid .grd identifier", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), (s) => {
        expect(snakeName(s)).toMatch(/^[a-z][a-z0-9_]*$/);
      }),
    );
  });

  it("tells PNG from Aseprite from anything else by the first bytes", () => {
    expect(kindOf(encodePng(1, 1, rgbaOf([[K]])))).toBe("png");
    expect(kindOf(encodeAseprite({ w: 1, h: 1, layers: [{ name: "a" }], frames: [{ cels: [] }] }))).toBe("aseprite");
    expect(kindOf(Uint8Array.of(1, 2, 3))).toBeNull();
  });
});

describe("PNG import: palettes (R5.1)", () => {
  const picture = rgbaOf([[K, W, CLEAR], [R, K, W]]);

  it("keeps the active palette when the image already uses only its colors", () => {
    const out = importFile(req("ghost.png", encodePng(3, 2, picture)));
    expect(out.ok).toBe(true);
    expect(out.newPalette).toBeNull();
    expect(out.palette).toBe("sweetie");
    expect(out.sprites).toEqual([{ name: "ghost", width: 3, height: 2, fps: null, frames: [["kw.", "rkw"]] }]);
    expect(out.summary).toMatchObject({ mode: "active", quantized: 0, colors: 3 });
    expect(out.diagnostics).toEqual([]);
  });

  it("makes a new palette from the image's own colors when they are few and not all in the active palette", () => {
    const other = rgbaOf([[[10, 20, 30, 255], [200, 210, 220, 255], CLEAR], [[100, 0, 0, 255], [10, 20, 30, 255], [200, 210, 220, 255]]]);
    const out = importFile(req("blob.png", encodePng(3, 2, other)));
    expect(out.newPalette).not.toBeNull();
    expect(out.palette).toBe("blob_palette");
    const chars = new Map(out.newPalette!.entries.map((e) => [e.color, e.char]));
    expect(chars.get("transparent")).toBe(".");
    expect(chars.get("#0a141e")).toBe("k");
    expect(chars.get("#c8d2dc")).toBe("w");
    const [row0, row1] = out.sprites[0]!.frames[0]!;
    expect(row0).toBe(`${chars.get("#0a141e")}${chars.get("#c8d2dc")}.`);
    expect(row1).toBe(`${chars.get("#640000")}${chars.get("#0a141e")}${chars.get("#c8d2dc")}`);
    expect(out.summary.mode).toBe("new");
  });

  it("maps to the nearest active color when the image has more than 64 colors", () => {
    const out = importFile(req("big.png", manyColors(70)));
    expect(out.newPalette).toBeNull();
    expect(out.summary.mode).toBe("active");
    expect(out.summary.quantized).toBeGreaterThan(0);
    expect(out.diagnostics.map((d) => d.message).join(" ")).toMatch(/not in the palette and took the nearest color/);
    for (const ch of out.sprites[0]!.frames[0]![0]!) expect(".kwr").toContain(ch);
  });

  it("honors an explicit choice, and says when it cannot", () => {
    expect(importFile(req("ghost.png", encodePng(3, 2, picture), "new")).newPalette).not.toBeNull();
    const snapped = importFile(req("blob.png", encodePng(2, 1, rgbaOf([[[10, 20, 30, 255], [250, 250, 250, 255]]])), "active"));
    expect(snapped.newPalette).toBeNull();
    expect(snapped.sprites[0]!.frames[0]![0]).toBe("kw");
    const tooMany = importFile(req("big.png", manyColors(70), "new"));
    expect(tooMany.newPalette).toBeNull();
    expect(tooMany.diagnostics.map((d) => d.message).join(" ")).toMatch(/more than the 64 a new palette gets/);
    const noPalette = importFile(req("ghost.png", encodePng(3, 2, picture), "active", null));
    expect(noPalette.newPalette).not.toBeNull();
    expect(noPalette.diagnostics.map((d) => d.message).join(" ")).toMatch(/no palette yet/);
  });

  it("an active palette without a transparent char gets a warning, and transparent pixels take a color", () => {
    const solid: PaletteSpec = { name: "solid", entries: [{ char: "k", color: "#1a1c2c" }, { char: "w", color: "#f4f4f4" }] };
    const out = importFile(req("ghost.png", encodePng(2, 1, rgbaOf([[K, CLEAR]])), "auto", solid));
    expect(out.newPalette).not.toBeNull();
    const forced = importFile(req("ghost.png", encodePng(2, 1, rgbaOf([[K, CLEAR]])), "active", solid));
    expect(forced.diagnostics.map((d) => d.message).join(" ")).toMatch(/no transparent color/);
    expect(forced.sprites[0]!.frames[0]![0]).toBe("kk");
  });

  it("fails with a reason for unreadable, empty and unknown files", () => {
    const damaged = importFile(req("x.png", encodePng(2, 2, new Uint8Array(16)).subarray(0, 30)));
    expect(damaged.ok).toBe(false);
    expect(importFile(req("blank.png", encodePng(2, 2, new Uint8Array(16)))).diagnostics[0]!.message).toMatch(/no opaque pixels/);
    expect(importFile(req("x.gif", Uint8Array.of(71, 73, 70, 56, 57))).diagnostics[0]!.message).toMatch(/not a PNG or Aseprite/);
  });
});

describe("Aseprite import (R5.2)", () => {
  const body = rgbaOf([[K, W], [R, CLEAR]]);

  it("one layer is one sprite named after the file, with frames and an fps from the durations", () => {
    const bytes = encodeAseprite({ w: 2, h: 2, layers: [{ name: "Layer 1" }], frames: [{ duration: 125, cels: [{ layer: 0, w: 2, h: 2, pixels: body }] }, { duration: 125, cels: [{ layer: 0, w: 2, h: 2, pixels: rgbaOf([[R, R], [W, W]]) }] }] });
    const out = importFile(req("Hero Run.aseprite", bytes));
    expect(out.ok).toBe(true);
    expect(out.sprites).toEqual([{ name: "hero_run", width: 2, height: 2, fps: 8, frames: [["kw", "r."], ["rr", "ww"]] }]);
    expect(out.palette).toBe("sweetie");
  });

  it("each visible layer is a sprite; hidden and empty layers are not, and the reader says so", () => {
    const bytes = encodeAseprite({
      w: 2,
      h: 2,
      layers: [{ name: "Body" }, { name: "Hidden", visible: false }, { name: "Empty" }, { name: "Eyes" }],
      frames: [{ cels: [{ layer: 0, w: 2, h: 2, pixels: body }, { layer: 3, w: 1, h: 1, pixels: rgbaOf([[R]]) }] }],
    });
    const out = importFile(req("ghost.ase", bytes));
    expect(out.sprites.map((s) => s.name)).toEqual(["ghost_body", "ghost_eyes"]);
    expect(out.sprites[1]!.frames[0]).toEqual(["r.", ".."]);
    const notes = out.diagnostics.map((d) => d.message).join(" | ");
    expect(notes).toMatch(/1 hidden layer was not imported/);
    expect(notes).toMatch(/layer "Empty" has no pixels/);
  });

  it("tags become timelines of hold keys on the sprite's frame, with the tag's direction and each frame's duration", () => {
    const frames = [125, 250, 125].map((duration, i) => ({ duration, cels: [{ layer: 0, w: 2, h: 2, pixels: rgbaOf([[i % 2 === 0 ? K : W, W], [R, R]]) }] }));
    const bytes = encodeAseprite({
      w: 2,
      h: 2,
      layers: [{ name: "a" }],
      frames,
      tags: [{ name: "Walk Cycle", from: 0, to: 2, direction: 2, repeat: 0 }, { name: "hit", from: 1, to: 1, repeat: 1 }, { name: "gone", from: 5, to: 6 }],
    });
    const out = importFile(req("hero.aseprite", bytes));
    expect(out.sprites[0]!.fps).toBe(6);
    expect(out.tags).toEqual([
      // 6 fps: 125 ms is 1 frame (0.75 rounds to 1), 250 ms is 2 (1.5 rounds up).
      { name: "walk_cycle", sprite: "hero", frames: 1 + 2 + 1 + 2, fps: 6, loop: true, keys: [{ frame: 0, value: 0 }, { frame: 1, value: 1 }, { frame: 3, value: 2 }, { frame: 4, value: 1 }] },
      { name: "hit", sprite: "hero", frames: 2, fps: 6, loop: false, keys: [{ frame: 0, value: 1 }] },
    ]);
    expect(out.diagnostics.map((d) => d.message).join(" ")).toMatch(/tag "gone" names frames the file does not have/);
  });

  it("nine-patch slices become nine-slice rules, and a slice smaller than the canvas crops its sprite", () => {
    const px = new Uint8Array(8 * 8 * 4);
    for (let i = 0; i < 64; i++) px.set(i % 2 === 0 ? K : W, i * 4);
    const full = importFile(req("ui.aseprite", encodeAseprite({ w: 8, h: 8, layers: [{ name: "panel" }], frames: [{ cels: [{ layer: 0, w: 8, h: 8, pixels: px }] }], slices: [{ name: "panel", x: 0, y: 0, w: 8, h: 8, center: { x: 2, y: 1, w: 4, h: 5 } }] })));
    expect(full.slices).toEqual([{ sprite: "ui", top: 1, right: 2, bottom: 2, left: 2 }]);
    expect(full.sprites[0]).toMatchObject({ width: 8, height: 8 });
    const cropped = importFile(req("ui.aseprite", encodeAseprite({ w: 8, h: 8, layers: [{ name: "panel" }], frames: [{ cels: [{ layer: 0, w: 8, h: 8, pixels: px }] }], slices: [{ name: "panel", x: 2, y: 2, w: 4, h: 4, center: { x: 1, y: 1, w: 2, h: 2 } }] })));
    expect(cropped.sprites[0]).toMatchObject({ width: 4, height: 4 });
    expect(cropped.sprites[0]!.frames[0]).toHaveLength(4);
    expect(cropped.slices).toEqual([{ sprite: "ui", top: 1, right: 1, bottom: 1, left: 1 }]);
    const noCenter = importFile(req("ui.aseprite", encodeAseprite({ w: 8, h: 8, layers: [{ name: "panel" }], frames: [{ cels: [{ layer: 0, w: 8, h: 8, pixels: px }] }], slices: [{ name: "plain", x: 0, y: 0, w: 4, h: 4 }] })));
    expect(noCenter.slices).toEqual([]);
    expect(noCenter.diagnostics.map((d) => d.message).join(" ")).toMatch(/no 9-slice center/);
    const noMiddle = importFile(req("ui.aseprite", encodeAseprite({ w: 8, h: 8, layers: [{ name: "panel" }], frames: [{ cels: [{ layer: 0, w: 8, h: 8, pixels: px }] }], slices: [{ name: "panel", x: 0, y: 0, w: 8, h: 8, center: { x: 0, y: 0, w: 0, h: 8 } }] })));
    expect(noMiddle.slices).toEqual([]);
  });

  it("an Aseprite file with nothing visible, or a broken one, is a failure with a reason", () => {
    expect(importFile(req("e.ase", encodeAseprite({ w: 2, h: 2, layers: [{ name: "a" }], frames: [{ cels: [] }] }))).diagnostics.map((d) => d.message).join(" ")).toMatch(/no visible pixels/);
    const good = encodeAseprite({ w: 2, h: 2, layers: [{ name: "a" }], frames: [{ cels: [{ layer: 0, w: 2, h: 2, pixels: body }] }] });
    expect(importFile(req("e.ase", good.subarray(0, 140))).ok).toBe(false);
  });
});

describe("tag timelines", () => {
  it("plays once through in the four directions", () => {
    const t = (direction: number, from = 0, to = 3) => tagSequence({ from, to, direction });
    expect(t(0)).toEqual([0, 1, 2, 3]);
    expect(t(1)).toEqual([3, 2, 1, 0]);
    expect(t(2)).toEqual([0, 1, 2, 3, 2, 1]);
    expect(t(3)).toEqual([3, 2, 1, 0, 1, 2]);
    expect(t(2, 1, 2)).toEqual([1, 2]);
    expect(t(2, 4, 4)).toEqual([4]);
  });

  it("property: keys are in order, start at 0, inside the timeline, and name frames of the sprite", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 3 }), fc.array(fc.integer({ min: 10, max: 900 }), { minLength: 6, maxLength: 6 }), fc.integer({ min: 1, max: 60 }), (a, b, direction, durations, fps) => {
        const tl = tagTimeline({ name: "t", from: Math.min(a, b), to: Math.max(a, b), direction, repeat: 0 }, "s", "t", durations, fps, 6);
        expect(tl).not.toBeNull();
        const keys = tl!.keys;
        expect(keys[0]!.frame).toBe(0);
        for (let i = 1; i < keys.length; i++) {
          expect(keys[i]!.frame).toBeGreaterThan(keys[i - 1]!.frame);
          expect(keys[i]!.value).not.toBe(keys[i - 1]!.value);
        }
        for (const k of keys) {
          expect(k.frame).toBeLessThan(tl!.frames);
          expect(k.value).toBeGreaterThanOrEqual(0);
          expect(k.value).toBeLessThan(6);
        }
      }),
    );
    expect(tagTimeline({ name: "t", from: 7, to: 8, direction: 0, repeat: 0 }, "s", "t", [100], 8, 3)).toBeNull();
  });

  it("fpsOf is the mean rate, from 1 to 60", () => {
    expect(fpsOf([100, 100])).toBe(10);
    expect(fpsOf([125])).toBe(8);
    expect(fpsOf([1])).toBe(60);
    expect(fpsOf([5000])).toBe(1);
  });
});
