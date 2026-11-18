import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { placeFloating } from "./floating";
import { hexToHsv, hsvToHex, parseHex } from "./ColorPicker";

describe("placeFloating", () => {
  it("opens below when it fits, and flips above when only the top has room", () => {
    expect(placeFloating({ x: 10, y: 10, w: 80, h: 20 }, { w: 100, h: 200 }, 800, 600).side).toBe("below");
    const p = placeFloating({ x: 10, y: 560, w: 80, h: 20 }, { w: 100, h: 300 }, 800, 600);
    expect(p.side).toBe("above");
    expect(p.top).toBe(560 - 300);
  });

  it("caps the height to the room on its side so a long menu scrolls instead of leaving the window", () => {
    const p = placeFloating({ x: 10, y: 300, w: 80, h: 20 }, { w: 100, h: 2000 }, 800, 600);
    expect(p.maxHeight).toBeLessThanOrEqual(600);
    expect(p.top).toBeGreaterThanOrEqual(0);
    expect(p.top + Math.min(2000, p.maxHeight)).toBeLessThanOrEqual(600);
  });

  it("property: never leaves the viewport horizontally or vertically", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1600 }), fc.integer({ min: 0, max: 900 }), fc.integer({ min: 1, max: 1200 }), fc.integer({ min: 1, max: 1200 }), (x, y, w, h) => {
        const vw = 1600, vh = 900;
        const p = placeFloating({ x, y, w: 0, h: 0 }, { w, h }, vw, vh);
        const shownW = Math.min(w, p.maxWidth), shownH = Math.min(h, p.maxHeight);
        return p.left >= 0 && p.left + shownW <= vw && p.top >= 0 && p.top + shownH <= vh + 1;
      }),
    );
  });
});

describe("color picker conversions", () => {
  it("parses #rgb and #rrggbb with or without the #, and rejects anything else", () => {
    expect(parseHex("#abc")).toBe("#aabbcc");
    expect(parseHex("1A1C2C")).toBe("#1a1c2c");
    expect(parseHex("#12345")).toBeNull();
    expect(parseHex("zzzzzz")).toBeNull();
  });

  it("property: hex -> hsv -> hex is the identity", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffff }), (n) => {
        const hex = `#${n.toString(16).padStart(6, "0")}`;
        return hsvToHex(...hexToHsv(hex)) === hex;
      }),
    );
  });
});
