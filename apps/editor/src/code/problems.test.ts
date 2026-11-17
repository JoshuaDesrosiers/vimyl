import { describe, expect, it } from "vitest";
import { parse } from "@griddle/lang";
import { jumpTarget, lineCol, problemsOf, type ProblemInputs } from "./problems";

const none: ProblemInputs = { grd: new Map(), scripts: [], types: new Map(), runtime: [] };

describe("problemsOf", () => {
  it("gathers every kind with its file, line and column, errors first and then by place", () => {
    const syntax = parse("griddle 1\nartboard A 8x {\n}\n").diagnostics;
    const list = problemsOf({
      grd: new Map([["hud.grd", syntax]]),
      scripts: [
        { severity: "error", code: "script/syntax", message: 'scripts/B.ts:3:7: Expected ";"', where: "scripts/B.ts" },
        { severity: "warning", code: "script/warning", message: "careful", where: "scripts/A.ts" },
      ],
      types: new Map([["scripts/A.ts", { text: "a\nb\nlet x: number = 'no';", diagnostics: [{ from: 6, to: 7, severity: "error", message: "Type 'string' is not assignable", code: 2322 }] }]]),
      runtime: [
        { severity: "error", code: "core/script-error", message: "Mover.update threw: boom", path: "scripts/Mover.ts", line: 12, col: 5, stack: "at update (scripts/Mover.ts:12:5)" },
        { severity: "info", code: "script/reloaded", message: "reloaded" },
      ],
    });
    const grd = list.filter((p) => p.source === "grd");
    expect(grd.length).toBeGreaterThan(0);
    expect(grd[0]).toMatchObject({ severity: "error", path: "hud.grd", line: 2 });
    expect(list.filter((p) => p.source !== "grd").map((p) => [p.severity, p.source, p.path, p.line, p.col])).toEqual([
      ["error", "types", "scripts/A.ts", 3, 3],
      ["error", "script", "scripts/B.ts", 3, 7],
      ["error", "runtime", "scripts/Mover.ts", 12, 5],
      ["warning", "script", "scripts/A.ts", null, null],
    ]);
    expect(list.find((p) => p.source === "script" && p.severity === "error")!.message).toBe('Expected ";"');
    expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
  });

  it("the same problem twice is one entry; info is not a problem; nothing gives an empty list", () => {
    const d = { severity: "error" as const, code: "x", message: "scripts/A.ts:1:1: bad", where: "scripts/A.ts" };
    expect(problemsOf({ ...none, scripts: [d, d] })).toHaveLength(1);
    expect(problemsOf({ ...none, runtime: [{ severity: "info", code: "i", message: "m" }] })).toEqual([]);
    expect(problemsOf(none)).toEqual([]);
  });

  it("lineCol and jumpTarget", () => {
    expect(lineCol("ab\ncd\nef", 0)).toEqual({ line: 1, col: 1 });
    expect(lineCol("ab\ncd\nef", 4)).toEqual({ line: 2, col: 2 });
    expect(lineCol("ab", 99)).toEqual({ line: 1, col: 3 });
    const [p] = problemsOf({ ...none, scripts: [{ severity: "error", code: "x", message: "scripts/A.ts:4:2: bad", where: "scripts/A.ts" }] });
    expect(jumpTarget(p!)).toEqual({ path: "scripts/A.ts", line: 4, col: 2 });
    expect(jumpTarget({ ...p!, path: null })).toBeNull();
    expect(jumpTarget({ ...p!, line: null, col: null })).toEqual({ path: "scripts/A.ts", line: 1, col: 1 });
  });
});
