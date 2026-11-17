import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isAseprite, layerFrame, parseAseprite, spriteLayers } from "./aseprite";
import { encodeAseprite, rgbaOf } from "./test-files";

const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];
const CLEAR = [0, 0, 0, 0];

function must(bytes: Uint8Array) {
  const r = parseAseprite(bytes);
  if (!r.ok) throw new Error(r.diagnostics[0]!.message);
  return r;
}

describe("Aseprite reader (R5.2)", () => {
  it("reads the header, layers, frame durations and cels (raw, compressed and linked)", () => {
    const px = rgbaOf([[RED, GREEN]]);
    const bytes = encodeAseprite({
      w: 4,
      h: 2,
      layers: [{ name: "body" }, { name: "glow", opacity: 128 }],
      frames: [
        { duration: 100, cels: [{ layer: 0, w: 2, h: 1, pixels: px, x: 1, y: 1, kind: "zlib" }, { layer: 1, w: 2, h: 1, pixels: px, kind: "raw" }] },
        { duration: 250, cels: [{ layer: 0, w: 2, h: 1, pixels: px, kind: { linkTo: 0 } }] },
      ],
    });
    expect(isAseprite(bytes)).toBe(true);
    const { file } = must(bytes);
    expect([file.w, file.h, file.durations]).toEqual([4, 2, [100, 250]]);
    expect(file.layers.map((l) => [l.name, l.visible, l.type, l.opacity])).toEqual([["body", true, 0, 255], ["glow", true, 0, 128]]);
    // The cel is placed at its offset on a canvas the size of the sprite.
    expect([...layerFrame(file, 0, 0)]).toEqual([...rgbaOf([[CLEAR, CLEAR, CLEAR, CLEAR], [CLEAR, RED, GREEN, CLEAR]])]);
    // The linked cel shows the same image in the second frame.
    expect([...layerFrame(file, 0, 1)]).toEqual([...layerFrame(file, 0, 0)]);
    // Layer opacity scales alpha: 255 * 128 / 255.
    expect(layerFrame(file, 1, 0)[3]).toBe(128);
    // A layer with no cel in a frame is transparent there.
    expect(layerFrame(file, 1, 1).every((v) => v === 0)).toBe(true);
  });

  it("clips cels that hang over the canvas", () => {
    const px = rgbaOf([[RED, RED, RED], [GREEN, GREEN, GREEN]]);
    const { file } = must(encodeAseprite({ w: 2, h: 2, layers: [{ name: "a" }], frames: [{ cels: [{ layer: 0, w: 3, h: 2, pixels: px, x: -1, y: 1 }] }] }));
    expect([...layerFrame(file, 0, 0)]).toEqual([...rgbaOf([[CLEAR, CLEAR], [RED, RED]])]);
  });

  it("reads indexed files through the palette chunk (the transparent index stays clear) and grayscale files", () => {
    const palette = [[0, 0, 0, 0], [10, 20, 30, 255], [200, 100, 50, 255]];
    const idx = Uint8Array.of(0, 1, 2, 1);
    const ind = must(encodeAseprite({ w: 2, h: 2, depth: 8, palette, transparentIndex: 0, layers: [{ name: "a" }], frames: [{ cels: [{ layer: 0, w: 2, h: 2, pixels: idx }] }] })).file;
    expect([...layerFrame(ind, 0, 0)]).toEqual([...rgbaOf([[CLEAR, [10, 20, 30]], [[200, 100, 50], [10, 20, 30]]])]);
    const gray = must(encodeAseprite({ w: 2, h: 1, depth: 16, layers: [{ name: "a" }], frames: [{ cels: [{ layer: 0, w: 2, h: 1, pixels: Uint8Array.of(50, 255, 90, 0) }] }] })).file;
    expect([...layerFrame(gray, 0, 0)]).toEqual([50, 50, 50, 255, 90, 90, 90, 0]);
  });

  it("reads tags and nine-patch slices", () => {
    const { file } = must(
      encodeAseprite({
        w: 8,
        h: 8,
        layers: [{ name: "a" }],
        frames: [{ cels: [] }, { cels: [] }, { cels: [] }],
        tags: [{ name: "walk", from: 0, to: 2, direction: 2, repeat: 0 }, { name: "hit", from: 1, to: 1, repeat: 1 }],
        slices: [{ name: "panel", x: 0, y: 0, w: 8, h: 8, center: { x: 2, y: 2, w: 4, h: 4 } }, { name: "plain", x: 1, y: 1, w: 3, h: 3 }],
      }),
    );
    expect(file.tags).toEqual([
      { name: "walk", from: 0, to: 2, direction: 2, repeat: 0 },
      { name: "hit", from: 1, to: 1, direction: 0, repeat: 1 },
    ]);
    expect(file.slices).toEqual([
      { name: "panel", x: 0, y: 0, w: 8, h: 8, center: { x: 2, y: 2, w: 4, h: 4 } },
      { name: "plain", x: 1, y: 1, w: 3, h: 3, center: null },
    ]);
  });

  it("hidden layers, and layers inside hidden groups, are not sprites; groups never are", () => {
    const { file } = must(
      encodeAseprite({
        w: 1,
        h: 1,
        layers: [{ name: "shown" }, { name: "hidden", visible: false }, { name: "group", type: 1 }, { name: "in group", level: 1 }, { name: "hidden group", type: 1, visible: false }, { name: "in hidden", level: 1 }, { name: "after", level: 0 }],
        frames: [{ cels: [] }],
      }),
    );
    expect(spriteLayers(file).map((i) => file.layers[i]!.name)).toEqual(["shown", "in group", "after"]);
  });

  it("a file that is not Aseprite, or is cut short or damaged, is a diagnostic and never an exception", () => {
    expect(parseAseprite(Uint8Array.of(1, 2, 3)).ok).toBe(false);
    const good = encodeAseprite({ w: 3, h: 3, layers: [{ name: "a" }], frames: [{ cels: [{ layer: 0, w: 3, h: 3, pixels: new Uint8Array(36).fill(200) }] }], tags: [{ name: "t", from: 0, to: 0 }] });
    const cut = parseAseprite(good.subarray(0, good.length - 10));
    expect(cut.ok).toBe(false);
    if (!cut.ok) expect(cut.diagnostics[0]!.message).toMatch(/ends too early|damaged/);
    fc.assert(
      fc.property(fc.array(fc.nat({ max: good.length - 1 }), { maxLength: 8 }), fc.array(fc.integer({ min: 0, max: 255 }), { maxLength: 8 }), (at, vals) => {
        const m = good.slice();
        at.forEach((i, n) => (m[i] = vals[n] ?? 0));
        expect(() => parseAseprite(m)).not.toThrow();
        for (let cutAt = 0; cutAt < good.length; cutAt += 13) expect(() => parseAseprite(m.subarray(0, cutAt))).not.toThrow();
      }),
      { numRuns: 150 },
    );
  });
});
