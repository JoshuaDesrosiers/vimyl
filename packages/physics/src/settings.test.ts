import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parse, print, stripSpans, type ArtboardNode } from "@griddle/lang";
import { DEFAULT_SETTINGS, MAX_LAYERS, layerIndex, physicsNode, physicsSettings, resolveLayers, toMeters, toPixels, type WorldSettings } from "./settings";

describe("units (R2.1)", () => {
  it("px to meters and back is the identity at the default scale, exactly", () => {
    fc.assert(
      fc.property(fc.integer({ min: -100_000, max: 100_000 }), fc.integer({ min: 0, max: 15 }), (px, frac) => {
        const v = px + frac / 16;
        expect(toPixels(toMeters(v, 16), 16)).toBe(v);
      }),
    );
  });

  it("round-trips within float32 precision at any scale", () => {
    fc.assert(
      fc.property(fc.double({ min: -5000, max: 5000, noNaN: true }), fc.double({ min: 1, max: 256, noNaN: true }), (px, scale) => {
        const back = toPixels(Math.fround(toMeters(px, scale)), scale);
        expect(Math.abs(back - px)).toBeLessThanOrEqual(Math.abs(px) * 1e-6 + 1e-6);
      }),
    );
  });

  it("16 px is one meter by default", () => {
    expect(toMeters(16, DEFAULT_SETTINGS.scale)).toBe(1);
    expect(toPixels(0.5, DEFAULT_SETTINGS.scale)).toBe(8);
  });
});

describe("world settings (R2.2)", () => {
  it("defaults: 300 px/s² down, 16 px per meter, 60 Hz, one default layer, standard build", () => {
    expect(physicsSettings(null)).toEqual({ gravityX: 0, gravityY: 300, scale: 16, rate: 60, layers: ["default"], deterministic: false });
  });

  it("come from the artboard's physics block, setting by setting", () => {
    const f = parse("griddle 1\nartboard A 8x8 {\n  physics { gravity 5,-6  scale 8  rate 120  layers [a, b]  deterministic true }\n}\n").file;
    const board = f.decls[0] as ArtboardNode;
    expect(physicsSettings(board.physics)).toEqual({ gravityX: 5, gravityY: -6, scale: 8, rate: 120, layers: ["default", "a", "b"], deterministic: true });
    const rate30 = (parse("griddle 1\nartboard A 8x8 {\n  physics { rate 30 }\n}\n").file.decls[0] as ArtboardNode).physics;
    expect(physicsSettings(rate30).rate).toBe(30);
  });

  it("overrides win, and layers always include default, first unless listed", () => {
    expect(physicsSettings(null, { gravityY: 1, layers: ["x"] })).toMatchObject({ gravityY: 1, layers: ["default", "x"] });
    expect(resolveLayers(["x", "default", "y"])).toEqual(["x", "default", "y"]);
    expect(resolveLayers(null)).toEqual(["default"]);
    expect(resolveLayers(["a", "a", "b"])).toEqual(["default", "a", "b"]);
    expect(resolveLayers(Array.from({ length: 30 }, (_, i) => `l${i}`))).toHaveLength(MAX_LAYERS);
  });

  it("layerIndex finds the bit of a name", () => {
    expect(layerIndex(["default", "player"], "player")).toBe(1);
    expect(layerIndex(["default"], "nope")).toBe(-1);
  });
});

describe("writing settings back (the editor's inspector)", () => {
  const arb: fc.Arbitrary<WorldSettings> = fc.record({
    gravityX: fc.integer({ min: -999, max: 999 }),
    gravityY: fc.integer({ min: -999, max: 999 }),
    scale: fc.integer({ min: 1, max: 64 }),
    rate: fc.integer({ min: 1, max: 240 }),
    layers: fc.uniqueArray(fc.constantFrom("player", "enemy", "pickup", "water", "ground"), { maxLength: 5 }).map((l) => resolveLayers(l)),
    deterministic: fc.boolean(),
  });

  it("property: settings -> physics node -> printed `.grd` -> parsed -> settings is the identity", () => {
    fc.assert(
      fc.property(arb, (s) => {
        const node = physicsNode(s);
        const file = parse(`griddle 1\nartboard A 8x8 {\n}\n`).file;
        (file.decls[0] as ArtboardNode).physics = node;
        const text = print(file);
        const back = parse(text);
        expect(back.diagnostics).toEqual([]);
        expect(physicsSettings((back.file.decls[0] as ArtboardNode).physics)).toEqual(s);
        // Settings equal to the defaults are not written.
        if (node !== null) {
          if (s.scale === 16) expect(node.scale).toBeNull();
          if (s.rate === 60) expect(node.rate).toBeNull();
        }
      }),
      { numRuns: 200 },
    );
  });

  it("all defaults write no block at all; an existing block keeps its comments", () => {
    expect(physicsNode(physicsSettings(null))).toBeNull();
    const prev = (parse("griddle 1\nartboard A 8x8 {\n  // the moon\n  physics { scale 4 }\n}\n").file.decls[0] as ArtboardNode).physics!;
    const next = physicsNode(physicsSettings(prev, { scale: 16 }), prev)!;
    expect(next.scale).toBeNull();
    expect(stripSpans(next).comments).toEqual([" the moon"]);
  });
});
