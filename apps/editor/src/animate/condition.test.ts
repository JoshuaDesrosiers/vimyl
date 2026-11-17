import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { printExpr } from "@griddle/lang";
import { TEST_REGISTRY, hudFile } from "../model/test-ops";
import { checkTrigger, completionsAt, parseCondition, triggerPaths } from "./condition";

const file = hudFile();
const MACHINE = "Hud_Logic";

describe("parseCondition", () => {
  it("accepts the conditions of the example and gives back the expression", () => {
    for (const text of ["Player.hp < 25", "Player.hp >= 25", "not (Player.isHurt and Player.hp > 3)", "start_btn.hovered or start_btn.focused", "true", "1 + 2 * 3 > 6"]) {
      const r = parseCondition(text);
      expect(r.problems, text).toEqual([]);
      expect(r.expr, text).not.toBeNull();
    }
    expect(printExpr(parseCondition("Player.hp<25").expr!)).toBe("Player.hp < 25");
  });

  it("reports a syntax error with the column in the text the user typed", () => {
    const r = parseCondition("Player.hp < ");
    expect(r.expr).toBeNull();
    expect(r.problems.length).toBeGreaterThan(0);
    expect(r.problems[0]!.severity).toBe("error");
    expect(r.problems[0]!.col).toBeGreaterThanOrEqual(1);
    const at = parseCondition("Player.hp @ 3");
    expect(at.problems[0]!.col).toBe(11);
  });

  it("an empty condition is a problem with a hint of what to write", () => {
    for (const t of ["", "   "]) {
      const r = parseCondition(t);
      expect(r.expr).toBeNull();
      expect(r.problems[0]!.message).toMatch(/condition/);
    }
  });

  it("never throws, and a result has an expression or a problem, never neither", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (text) => {
        const r = parseCondition(text);
        expect(r.expr !== null || r.problems.length > 0).toBe(true);
        if (r.expr !== null) expect(r.problems.filter((p) => p.severity === "error")).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });

  it("text that tries to close the scaffold's block is an error, not a second transition", () => {
    const r = parseCondition("true }\n  a -> a when true");
    expect(r.expr === null || printExpr(r.expr) === "true").toBe(true);
    expect(r.problems.length + (r.expr === null ? 0 : 1)).toBeGreaterThan(0);
  });

  it("generated expressions print and parse back to the same text", () => {
    const atom = fc.constantFrom("Player.hp", "Player.score", "start_btn.hovered", "true", "false", "3", "42");
    const op = fc.constantFrom("<", ">", "<=", ">=", "==", "!=", "and", "or", "+", "-");
    fc.assert(
      fc.property(atom, fc.array(fc.tuple(op, atom), { maxLength: 3 }), (first, rest) => {
        const text = [first, ...rest.flat()].join(" ");
        const r = parseCondition(text);
        if (r.expr === null) return;
        const printed = printExpr(r.expr);
        expect(printExpr(parseCondition(printed).expr!)).toBe(printed);
      }),
    );
  });
});

describe("checkTrigger", () => {
  const find = (): number => {
    const m = file.decls.find((d) => d.kind === "machine")!;
    if (m.kind !== "machine") throw new Error();
    return m.transitions.findIndex((t) => t.trigger.kind === "when");
  };

  it("passes a valid condition", () => {
    const { expr } = parseCondition("Player.hp < 50");
    expect(checkTrigger(file, TEST_REGISTRY, MACHINE, find(), { kind: "when", expr: expr! })).toEqual([]);
  });

  it("reports the validator's message for a path that does not exist, a wrong type, and a trigger read as a value", () => {
    const check = (text: string) => checkTrigger(file, TEST_REGISTRY, MACHINE, find(), { kind: "when", expr: parseCondition(text).expr! });
    expect(check("Player.nope < 3").map((p) => p.message).join(" ")).toMatch(/no property|unknown/i);
    expect(check("Player.nope < 3").some((p) => p.severity === "error")).toBe(true);
    expect(check("Player.name < 3").some((p) => p.severity === "error")).toBe(true);
    expect(check("Player.isHurt").some((p) => p.severity === "error")).toBe(true);
    expect(check("ghost_nope.hovered").some((p) => p.severity === "error")).toBe(true);
    expect(check("ghost.hovered").filter((p) => p.severity === "error")).toEqual([]);
  });

  it("an `on` trigger must be a trigger property", () => {
    const ok = checkTrigger(file, TEST_REGISTRY, MACHINE, find(), { kind: "on", path: { kind: "path", segments: ["Player", "isHurt"], span: { line: 1, col: 1, len: 0 } } });
    expect(ok).toEqual([]);
    const bad = checkTrigger(file, TEST_REGISTRY, MACHINE, find(), { kind: "on", path: { kind: "path", segments: ["Player", "hp"], span: { line: 1, col: 1, len: 0 } } });
    expect(bad.some((p) => p.severity === "error")).toBe(true);
  });

  it("returns nothing for a machine or transition that is not there", () => {
    expect(checkTrigger(file, TEST_REGISTRY, "Nope", 0, { kind: "afterEnd" })).toEqual([]);
    expect(checkTrigger(file, TEST_REGISTRY, MACHINE, 99, { kind: "afterEnd" })).toEqual([]);
  });
});

describe("completionsAt", () => {
  it("offers view model properties that can be read, without triggers, matching what is typed", () => {
    const c = completionsAt("Player.h", 8, file);
    expect(c.from).toBe(0);
    expect(c.to).toBe(8);
    expect(c.items.map((i) => i.label)).toContain("Player.hp");
    expect(completionsAt("Player.", 7, file).items.map((i) => i.label)).not.toContain("Player.isHurt");
    expect(completionsAt("Player.", 7, file).items.every((i) => i.label.startsWith("Player."))).toBe(true);
  });

  it("completes the word at the caret, not the whole text, and is case-insensitive", () => {
    const text = "Player.hp < 3 and ghost.h";
    const c = completionsAt(text, text.length, file);
    expect(c.from).toBe(text.length - "ghost.h".length);
    expect(c.items.map((i) => i.label)).toContain("ghost.hovered");
    expect(completionsAt("PLAYER.H", 8, file).items.map((i) => i.label)).toContain("Player.hp");
  });

  it("offers keywords, after paths, and node inputs for the file's artboard nodes", () => {
    const c = completionsAt("a", 1, file);
    expect(c.items.map((i) => i.label)).toContain("and");
    const all = completionsAt("", 0, file, 100).items;
    expect(all.some((i) => i.label === "start_btn.hovered" || i.label === "ghost.pressed")).toBe(true);
    const labels = all.map((i) => i.label);
    expect(labels.indexOf("and")).toBeGreaterThan(labels.indexOf("Player.hp"));
  });

  it("never offers more than the limit, and an exact match is not offered again", () => {
    expect(completionsAt("", 0, file, 3).items).toHaveLength(3);
    expect(completionsAt("Player.hp", 9, file).items.map((i) => i.label)).not.toContain("Player.hp");
  });

  it("lists the trigger paths for the `on` picker", () => {
    expect(triggerPaths(file)).toContain("Player.isHurt");
    expect(triggerPaths(file).every((p) => !p.endsWith(".hp"))).toBe(true);
  });

  it("any text and caret give a well-formed result", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), fc.nat(40), (text, c) => {
        const caret = Math.min(c, text.length);
        const r = completionsAt(text, caret, file);
        expect(r.from).toBeGreaterThanOrEqual(0);
        expect(r.from).toBeLessThanOrEqual(r.to);
        expect(r.to).toBe(caret);
        for (const i of r.items) expect(i.insert.length).toBeGreaterThan(0);
      }),
    );
  });
});