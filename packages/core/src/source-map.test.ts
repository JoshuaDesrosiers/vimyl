import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SourceMapIndex, SourceMaps, type SourceMapJson } from "./index";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Test encoder, the inverse of the decoder under test. */
function vlq(n: number): string {
  let v = n < 0 ? (-n << 1) | 1 : n << 1;
  let out = "";
  do {
    let digit = v & 31;
    v >>>= 5;
    if (v > 0) digit |= 32;
    out += B64[digit];
  } while (v > 0);
  return out;
}

interface Seg {
  genLine: number;
  genCol: number;
  src: number;
  line: number;
  col: number;
}

function encode(segs: Seg[]): string {
  const lines: string[][] = [];
  let src = 0;
  let line = 0;
  let col = 0;
  const lastGen: number[] = [];
  for (const s of segs) {
    while (lines.length <= s.genLine) lines.push([]);
    const prevGen = lastGen[s.genLine] ?? 0;
    lines[s.genLine]!.push(vlq(s.genCol - prevGen) + vlq(s.src - src) + vlq(s.line - line) + vlq(s.col - col));
    lastGen[s.genLine] = s.genCol;
    src = s.src;
    line = s.line;
    col = s.col;
  }
  return lines.map((l) => l.join(",")).join(";");
}

describe("SourceMapIndex", () => {
  it("decodes a hand-made map and finds the segment at or before a position", () => {
    const json: SourceMapJson = { version: 3, sources: ["A.ts", "B.ts"], mappings: encode([
      { genLine: 0, genCol: 0, src: 0, line: 0, col: 0 },
      { genLine: 0, genCol: 10, src: 0, line: 0, col: 12 },
      { genLine: 2, genCol: 4, src: 1, line: 20, col: 2 },
    ]) };
    const m = new SourceMapIndex(json);
    expect(m.find(1, 1)).toEqual({ source: "A.ts", line: 1, col: 1 });
    expect(m.find(1, 15)).toEqual({ source: "A.ts", line: 1, col: 13 });
    expect(m.find(3, 5)).toEqual({ source: "B.ts", line: 21, col: 3 });
    expect(m.find(2, 1)).toBeNull(); // no mapping on that generated line
    expect(m.find(9, 1)).toBeNull();
  });

  it("applies sourceRoot and ignores segments without a source", () => {
    const m = new SourceMapIndex({ version: 3, sources: ["x.ts"], sourceRoot: "src", mappings: "A,AAAA" });
    expect(m.find(1, 1)).toEqual({ source: "src/x.ts", line: 1, col: 1 });
  });

  it("property: decoding inverts the encoder for random segments", () => {
    const segArb = fc
      .array(fc.record({ genLine: fc.nat(8), genCol: fc.nat(200), src: fc.nat(2), line: fc.nat(500), col: fc.nat(120) }), { minLength: 1, maxLength: 30 })
      .map((a) => {
        // One segment per (line, col), ascending, as real maps are.
        const seen = new Set<string>();
        return a
          .filter((s) => (seen.has(`${s.genLine}:${s.genCol}`) ? false : (seen.add(`${s.genLine}:${s.genCol}`), true)))
          .sort((x, y) => x.genLine - y.genLine || x.genCol - y.genCol);
      });
    fc.assert(
      fc.property(segArb, (segs) => {
        const m = new SourceMapIndex({ version: 3, sources: ["a.ts", "b.ts", "c.ts"], mappings: encode(segs) });
        for (const s of segs) {
          expect(m.find(s.genLine + 1, s.genCol + 1)).toEqual({ source: ["a.ts", "b.ts", "c.ts"][s.src], line: s.line + 1, col: s.col + 1 });
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("SourceMaps", () => {
  const maps = new SourceMaps();
  maps.add("blob:abc", { version: 3, sources: ["Spawner.ts"], mappings: encode([{ genLine: 4, genCol: 0, src: 0, line: 9, col: 4 }]) });

  it("rewrites V8 and Firefox style frames of registered modules and leaves others", () => {
    const stack = ["Error: x", "    at Spawner.update (blob:abc:5:12)", "    at run (https://cdn.test/core.js:1:2)", "update@blob:abc:5:3"].join("\n");
    expect(maps.map(stack)).toBe(["Error: x", "    at Spawner.update (Spawner.ts:10:5)", "    at run (https://cdn.test/core.js:1:2)", "update@Spawner.ts:10:5"].join("\n"));
  });

  it("finds the first mapped frame", () => {
    expect(maps.firstPosition("Error\n  at a (x.js:1:1)\n  at b (blob:abc:5:1)")).toEqual({ source: "Spawner.ts", line: 10, col: 5 });
    expect(maps.firstPosition("no frames")).toBeNull();
  });

  it("forgets removed modules", () => {
    const m = new SourceMaps();
    m.add("f.js", { version: 3, sources: ["f.ts"], mappings: "AAAA" });
    expect(m.find("f.js", 1, 1)).not.toBeNull();
    m.remove("f.js");
    expect(m.find("f.js", 1, 1)).toBeNull();
  });
});
