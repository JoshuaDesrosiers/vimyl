import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parse, print, stripSpans, validate, type FileNode } from "@griddle/lang";
import { applyOps, type Op } from "../model/ops";
import { PALETTE_PRESETS } from "../inspector/node-props";
import { HUD_TEXT, TEST_REGISTRY, hudFile } from "../model/test-ops";
import { addColorOp, applyPresetOps, backgroundChar, charProblem, freeChar, moveColorOp, normalizeHex, paletteDecl, paletteWarnings, pixelCount, referenceProblem, remapOps, removeColorOps, setColorOp, spritesOf } from "./palette-model";
import { toPaintPalette } from "./pixels";

const ctx = { registry: TEST_REGISTRY };

/** Applies ops to the file and checks the result still prints, parses and validates without errors. */
function run(file: FileNode, ops: Op[]): FileNode {
  expect(ops.length).toBeGreaterThan(0);
  const r = applyOps(file, ops, ctx);
  expect(r).not.toBeNull();
  const text = print(r!.file, TEST_REGISTRY);
  const again = parse(text);
  expect(again.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  expect(validate(again.file, TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
  expect(stripSpans(again.file)).toEqual(stripSpans(r!.file));
  // One command: the inverse operations restore the file exactly.
  const back = applyOps(r!.file, r!.inverse, ctx);
  expect(stripSpans(back!.file)).toEqual(stripSpans(file));
  return r!.file;
}

const chars = (file: FileNode): string[] => paletteDecl(file, "sweetie")!.decl.entries.map((e) => e.char);

describe("the HUD example is a valid base", () => {
  it("has no errors to begin with", () => {
    expect(validate(hudFile(), TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
    expect(HUD_TEXT).toContain("palette sweetie");
  });
});

describe("characters and colors (R4.3)", () => {
  it("rejects bad palette characters, saying why, and finds a free one", () => {
    const have = ["k", "w"];
    expect(charProblem(have, "k")).toMatch(/already/);
    expect(charProblem(have, "kk")).toMatch(/one character/);
    expect(charProblem(have, " ")).toMatch(/space/);
    for (const c of ["{", "}", "#", '"', "/"]) expect(charProblem(have, c)).toMatch(/syntax/);
    expect(charProblem(have, "z")).toBeNull();
    expect(freeChar(have)).toBe("a");
    expect(freeChar([..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+*=~@$%&!?:;<>^|-_"])).toBeNull();
  });

  it("normalizes hex colors", () => {
    expect(normalizeHex("FF00aa")).toBe("#ff00aa");
    expect(normalizeHex("#abc")).toBe("#aabbcc");
    expect(normalizeHex(" #12345678 ")).toBe("#12345678");
    expect(normalizeHex("transparent")).toBe("transparent");
    expect(normalizeHex("nope")).toBeNull();
    expect(normalizeHex("#12")).toBeNull();
  });

  it("adds a color with a free character, at the end", () => {
    const file = run(hudFile(), [addColorOp(hudFile(), "sweetie", "#ff00ff")!]);
    expect(chars(file).slice(-2)).toEqual(["c", "a"]);
    expect(paletteDecl(file, "sweetie")!.decl.entries.at(-1)!.color).toBe("#ff00ff");
    expect(addColorOp(hudFile(), "sweetie", "#ff00ff", "k")).toBeNull();
    expect(addColorOp(hudFile(), "sweetie", "pink")).toBeNull();
    expect(addColorOp(hudFile(), "nope", "#ff00ff")).toBeNull();
  });

  it("changes a color and reorders entries", () => {
    const file = run(hudFile(), [setColorOp(hudFile(), "sweetie", "k", "#000000")!]);
    expect(paletteDecl(file, "sweetie")!.decl.entries.find((e) => e.char === "k")!.color).toBe("#000000");
    expect(setColorOp(hudFile(), "sweetie", "k", "#1a1c2c")).toBeNull();
    const moved = run(hudFile(), [moveColorOp(hudFile(), "sweetie", "c", 1)!]);
    expect(chars(moved).slice(0, 3)).toEqual([".", "c", "k"]);
    expect(moveColorOp(hudFile(), "sweetie", "c", 99)).toBeNull();
    expect(moveColorOp(hudFile(), "sweetie", "zz", 1)).toBeNull();
  });
});

describe("remap and remove (R4.3)", () => {
  it("merges one char into another across all sprites and references, as one command", () => {
    const f = hudFile();
    expect(pixelCount(f, "sweetie", "s")).toBe(0);
    expect(pixelCount(f, "sweetie", "y")).toBeGreaterThan(0);
    const merged = run(f, remapOps(f, "sweetie", "y", "g"));
    expect(pixelCount(merged, "sweetie", "y")).toBe(0);
    expect(chars(merged)).not.toContain("y");
    // `fill_low` was all y: it is all g now. The dialog text color=y became color=g.
    const fillLow = spritesOf(merged, "sweetie").find((s) => s.decl.name === "fill_low")!;
    expect(fillLow.decl.frames[0]!.rows).toEqual(["g", "g"]);
    expect(print(merged, TEST_REGISTRY)).toContain("text message align center color=g");
  });

  it("rewrites backgrounds, rect fills and timeline keys too", () => {
    const f = hudFile();
    const merged = run(f, remapOps(f, "sweetie", "s", "k"));
    expect(print(merged, TEST_REGISTRY)).toContain("rect floor at 0,54 size 96x10 fill=k");
    const viaRed = run(f, remapOps(f, "sweetie", "r", "y"));
    // hurt_flash animates message.color between r and w.
    expect(print(viaRed, TEST_REGISTRY)).toMatch(/message\.color\s+0:y\s+3:w\s+6:y/);
    const bg = run(f, remapOps(f, "sweetie", "k", "n"));
    expect(print(bg, TEST_REGISTRY)).toContain("bg=n");
  });

  it("keeps the entry when asked, and does nothing for chars that are not there or are the same", () => {
    const f = hudFile();
    const kept = run(f, remapOps(f, "sweetie", "y", "g", true));
    expect(chars(kept)).toContain("y");
    expect(pixelCount(kept, "sweetie", "y")).toBe(0);
    expect(remapOps(f, "sweetie", "y", "y")).toEqual([]);
    expect(remapOps(f, "sweetie", "zz", "y")).toEqual([]);
    expect(remapOps(f, "sweetie", "y", "zz")).toEqual([]);
    expect(remapOps(f, "nope", "y", "g")).toEqual([]);
  });

  it("removing a color turns its pixels into another char; nothing is left with a char the palette lacks", () => {
    const f = hudFile();
    const next = run(f, removeColorOps(f, "sweetie", "r", "y"));
    expect(chars(next)).not.toContain("r");
    expect(pixelCount(next, "sweetie", "r")).toBe(0);
    // The transparent char cannot stand in for r where a timeline animates it, and the planner says so instead of breaking the file.
    expect(referenceProblem(f, "sweetie", "r", ".")).toMatch(/timeline hurt_flash/);
    expect(removeColorOps(f, "sweetie", "r", ".")).toEqual([]);
    expect(removeColorOps(f, "sweetie", "c", ".").length).toBeGreaterThan(0);
    expect(removeColorOps(f, "sweetie", "r", "r")).toEqual([]);
    expect(removeColorOps(f, "sweetie", "r", "zz")).toEqual([]);
  });

  it("property: merging any two chars leaves no use of the merged char, and undo restores the file", () => {
    const f = hudFile();
    const cs = chars(f);
    fc.assert(
      fc.property(fc.constantFrom(...cs), fc.constantFrom(...cs), fc.boolean(), (from, to, keep) => {
        const ops = remapOps(f, "sweetie", from, to, keep);
        if (from === to) {
          expect(ops).toEqual([]);
          return;
        }
        if (ops.length === 0) return;
        const r = applyOps(f, ops, ctx)!;
        expect(pixelCount(r.file, "sweetie", from)).toBe(0);
        expect(pixelCount(r.file, "sweetie", to)).toBeGreaterThanOrEqual(pixelCount(f, "sweetie", to));
        expect(pixelCount(r.file, "sweetie", to)).toBe(pixelCount(f, "sweetie", to) + pixelCount(f, "sweetie", from));
        expect(validate(r.file, TEST_REGISTRY).filter((d) => d.severity === "error" && d.code === "grd/unknown-char" )).toEqual([]);
        expect(stripSpans(applyOps(r.file, r.inverse, ctx)!.file)).toEqual(stripSpans(f));
      }),
      { numRuns: 60 },
    );
  });
});

describe("presets (R4.2)", () => {
  it("writes a preset's colors into the palette, keeping chars and transparent entries", () => {
    const f = hudFile();
    const dusk = PALETTE_PRESETS.find((p) => p.name === "dusk")!;
    const ops = applyPresetOps(f, dusk);
    const next = run(f, ops);
    const entries = paletteDecl(next, "sweetie")!.decl.entries;
    expect(entries.find((e) => e.char === "k")!.color).toBe("#120e1e");
    expect(entries.find((e) => e.char === ".")!.color).toBe("transparent");
    expect(chars(next)).toEqual(chars(f));
    expect(applyPresetOps(next, dusk)).toEqual([]);
  });
});

describe("contrast warnings (R4.3)", () => {
  it("names the colors that are hard to see on the background, with their ratios", () => {
    const f = hudFile();
    const w = paletteWarnings(toPaintPalette(paletteDecl(f, "sweetie")!.decl), backgroundChar(f));
    const low = w.find((x) => x.kind === "low-contrast")!;
    expect(low.chars).toContain("s");
    expect(low.chars).not.toContain("w");
    expect(low.chars).not.toContain("k");
    expect(low.message).toMatch(/s \(1\.\d:1\)/);
    expect(w.find((x) => x.kind === "unreadable")).toBeUndefined();
  });

  it("flags identical colors, and a palette with no readable pair", () => {
    const f = parse("griddle 1\n\npalette p {\n  . transparent\n  a #808080\n  b #808080\n  c #858585\n}\n").file;
    const w = paletteWarnings(toPaintPalette(paletteDecl(f, "p")!.decl), "a");
    expect(w.find((x) => x.kind === "duplicate")!.chars).toEqual(["a", "b"]);
    expect(w.find((x) => x.kind === "unreadable")!.message).toMatch(/no two colors reach 4\.5:1/);
    expect(w.find((x) => x.kind === "low-contrast")!.chars).toEqual(["b", "c"]);
  });

  it("has nothing to say about a high-contrast palette or a missing background", () => {
    const f = parse("griddle 1\n\npalette p {\n  . transparent\n  k #000000\n  w #ffffff\n}\n").file;
    const pal = toPaintPalette(paletteDecl(f, "p")!.decl);
    expect(paletteWarnings(pal, "k")).toEqual([]);
    expect(paletteWarnings(pal, null)).toEqual([]);
  });
});
