import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { HUD_TEXT, repoFile } from "../model/test-ops";
import { readFileSync } from "node:fs";
import { highlightGrd, highlightTs, splitLines } from "./highlight";

const join = (t: { text: string }[]): string => t.map((x) => x.text).join("");

describe("highlight", () => {
  it("tokens always concatenate to the source, for any text", () => {
    fc.assert(fc.property(fc.string({ maxLength: 400 }), (s) => { expect(join(highlightGrd(s))).toBe(s); }), { numRuns: 300 });
    fc.assert(fc.property(fc.string({ maxLength: 400 }), (s) => { expect(join(highlightTs(s))).toBe(s); }), { numRuns: 300 });
    fc.assert(fc.property(fc.array(fc.constantFrom("//", "/*", "*/", '"', "'", "`", "@field", "#fff", "\n", " ", "1.5", "Foo", "class", "\\"), { maxLength: 40 }), (p) => {
      const s = p.join("");
      expect(join(highlightGrd(s))).toBe(s);
      expect(join(highlightTs(s))).toBe(s);
    }));
  });

  it("colors .grd keywords, strings, numbers, colors, comments and component names", () => {
    const cls = (src: string) => highlightGrd(src).map((t) => `${t.cls}:${t.text}`);
    expect(cls('rect floor at 0,54 // ground')).toEqual(["k:rect", ": floor ", "k:at", ": ", "n:0", ":,", "n:54", ": ", "c:// ground"]);
    expect(cls('text hp "HP" color=y')).toContain('s:"HP"');
    expect(cls("k  #1a1c2c")).toContain("n:#1a1c2c");
    expect(cls("  PlayerController { speed: 48 }")).toContain("b:PlayerController");
    expect(highlightGrd(HUD_TEXT).some((t) => t.cls === "c")).toBe(true);
  });

  it("colors TypeScript decorators, keywords, strings and numbers; a template string is one token", () => {
    const cls = (src: string) => highlightTs(src).map((t) => `${t.cls}:${t.text}`);
    expect(cls("@field() speed = 48;")).toEqual(["d:@field", ":() speed = ", "n:48", ":;"]);
    expect(cls("export class Mover extends Component {}")).toEqual(["k:export", ": ", "k:class", ": ", "b:Mover", ": ", "k:extends", ": ", "b:Component", ": {}"]);
    const t = highlightTs("const s = `a ${b} c`; // done");
    expect(t.find((x) => x.cls === "s")!.text).toBe("`a ${b} c`");
    expect(t.at(-1)).toEqual({ text: "// done", cls: "c" });
    const real = highlightTs(readFileSync(repoFile("examples/scripts/PlayerController.ts"), "utf8"));
    expect(real.filter((x) => x.cls === "d").length).toBeGreaterThanOrEqual(4);
  });

  it("splits tokens into lines without losing text", () => {
    const src = "a /* x\ny */ b\n\nc";
    const lines = splitLines(highlightTs(src));
    expect(lines.map(join)).toEqual(src.split("\n"));
    fc.assert(fc.property(fc.string({ maxLength: 200 }), (s) => { expect(splitLines(highlightGrd(s)).map(join)).toEqual(s.split("\n")); }));
  });

  it("markup in source stays text: no HTML is ever produced", () => {
    const tokens = highlightGrd('"<img src=x onerror=alert(1)>" // <script>');
    expect(join(tokens)).toBe('"<img src=x onerror=alert(1)>" // <script>');
    expect(tokens.every((t) => typeof t.text === "string")).toBe(true);
  });
});
