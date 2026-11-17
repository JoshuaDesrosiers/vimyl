import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { parse } from "@griddle/lang";
import { ComponentRegistry } from "./registry";
import { loadScene } from "./load";

const load = (body: string) => {
  const { file } = parse(`griddle 1\nartboard A 32x16 {\n${body}\n}\n`);
  return loadScene(file, { registry: new ComponentRegistry(), dev: false }).scene;
};

describe("text node font and size", () => {
  it("default to the built-in font at scale 1, and read `font=` and `size=` from the file", () => {
    const s = load('  text a at 0,0 "x"\n  text b at 0,6 "y" font=big size=3');
    expect(s.find("a")!.font).toBe("");
    expect(s.find("a")!.fontSize).toBe(1);
    expect(s.find("b")!.font).toBe("big");
    expect(s.find("b")!.fontSize).toBe(3);
  });

  it("the scale is always a whole number from 1 to 8, whatever is written (property)", () => {
    const s = load('  text a at 0,0 "x"');
    const n = s.find("a")!;
    fc.assert(
      fc.property(fc.oneof(fc.double({ noNaN: true }), fc.integer({ min: -3, max: 12 })), (v) => {
        n.fontSize = v;
        expect(Number.isInteger(n.fontSize)).toBe(true);
        expect(n.fontSize).toBeGreaterThanOrEqual(1);
        expect(n.fontSize).toBeLessThanOrEqual(8);
      }),
    );
  });

  it("a size or font set while running comes back to the file's value when the node is reset from its template", () => {
    const s = load('  text a at 0,0 "x" size=2 font=big');
    const n = s.find("a")!;
    n.fontSize = 5;
    n.font = "other";
    n.restore(n.template!);
    expect(n.fontSize).toBe(2);
    expect(n.font).toBe("big");
  });
});
