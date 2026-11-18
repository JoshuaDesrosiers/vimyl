import { describe, expect, it } from "vitest";
import { parse } from "@griddle/lang";
import { blankSprite, parseSpriteSize, starterPalette, validateAssetName } from "./new-asset";

const FILE = parse("griddle 1\npalette p {\n  . transparent\n  k #000000\n}\nsprite s 2x2 palette=p {\n  kk\n  kk\n}\n").file;

describe("new assets", () => {
  it("reads sizes like 24x24, 8 × 16 and 3*5, and refuses empty, zero and over 256", () => {
    expect(parseSpriteSize("24x24")).toEqual({ w: 24, h: 24 });
    expect(parseSpriteSize(" 8 × 16 ")).toEqual({ w: 8, h: 16 });
    expect(parseSpriteSize("3*5")).toEqual({ w: 3, h: 5 });
    for (const bad of ["", "0x4", "300x2", "abc", "4x"]) expect(parseSpriteSize(bad)).toBeNull();
  });

  it("a blank sprite has the size asked for, filled with the palette's transparent character", () => {
    const s = blankSprite(FILE, "new_one", 32, 8);
    expect([s.width, s.height, s.palette]).toEqual([32, 8, "p"]);
    expect(s.frames[0]!.rows).toHaveLength(8);
    expect(s.frames[0]!.rows.every((r) => r === ".".repeat(32))).toBe(true);
  });

  it("names are snake_case and unique; a starter palette has transparent, black and white", () => {
    expect(validateAssetName(FILE, "sprite", "s")).toMatch(/already/);
    expect(validateAssetName(FILE, "sprite", "Bad")).toMatch(/snake_case/);
    expect(validateAssetName(FILE, "sprite", "ok_name")).toBeNull();
    expect(starterPalette("x").entries.map((e) => e.char)).toEqual([".", "k", "w"]);
  });
});
