import fc from "fast-check";
import { parse, print, stripSpans, type FileNode, type Value } from "@griddle/lang";
import { describe, expect, it } from "vitest";
import { applyOps, type Op } from "../model/ops";
import { findNode } from "../model/tree";
import { TEST_REGISTRY, hudFile, randomOp } from "../model/test-ops";
import { CommandStack, type Change } from "./stack";

function makeStack(start: FileNode = hudFile(), clock: () => number = () => 0) {
  const state = { file: start };
  const stack = new CommandStack({ get: () => state.file, set: (f) => (state.file = f), context: () => ({ registry: TEST_REGISTRY }) }, clock);
  return { state, stack };
}

const at = (x: number, y: number): Value => ({ t: "vec", x, y });
const ghost = { owner: "Hud", id: "ghost" };
const move = (x: number): Op => ({ t: "setProp", node: ghost, key: "at", value: at(x, 42) });

describe("random operations then full undo", () => {
  it("restores the original AST exactly (spans included), and redo returns to the last state", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(1_000_000), { minLength: 5, maxLength: 120 }), (rolls) => {
        const original = hudFile();
        const { state, stack } = makeStack(original);
        let i = 0;
        const pick = (n: number): number => (n <= 0 ? 0 : rolls[i++ % rolls.length]! % n);
        const steps = 12 + (rolls[0]! % 20);
        for (let s = 0; s < steps; s++) stack.run("random", [randomOp(state.file, pick)]);
        const last = state.file;
        while (stack.undo() !== null);
        expect(state.file).toEqual(original);
        expect(stack.dirty.value).toBe(false);
        while (stack.redo() !== null);
        expect(state.file).toEqual(last);
      }),
      { numRuns: 150 },
    );
  });

  it("every intermediate file still prints and parses back to itself", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(1_000_000), { minLength: 5, maxLength: 80 }), (rolls) => {
        const { state, stack } = makeStack();
        let i = 0;
        const pick = (n: number): number => (n <= 0 ? 0 : rolls[i++ % rolls.length]! % n);
        for (let s = 0; s < 15; s++) {
          stack.run("random", [randomOp(state.file, pick)]);
          const text = print(state.file);
          const again = parse(text);
          expect(again.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
          expect(stripSpans(again.file)).toEqual(stripSpans(state.file));
        }
      }),
      { numRuns: 60 },
    );
  });

  it("a batch of operations is one command and one undo step", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(1_000_000), { minLength: 5, maxLength: 60 }), (rolls) => {
        const original = hudFile();
        const { state, stack } = makeStack(original);
        let i = 0;
        const pick = (n: number): number => (n <= 0 ? 0 : rolls[i++ % rolls.length]! % n);
        const ops: Op[] = [];
        let probe = state.file;
        for (let s = 0; s < 8; s++) {
          const op = randomOp(probe, pick);
          ops.push(op);
          const r = applyOps(probe, [op], { registry: TEST_REGISTRY });
          if (r !== null) probe = r.file;
        }
        const ran = stack.run("batch", ops);
        if (ran) {
          expect(stack.depth).toBe(1);
          stack.undo();
        }
        expect(state.file).toEqual(original);
      }),
      { numRuns: 100 },
    );
  });
});

describe("CommandStack", () => {
  it("skips operations that change nothing and records no step for them", () => {
    const { stack } = makeStack();
    expect(stack.run("nothing", [{ t: "setProp", node: ghost, key: "at", value: at(10, 42) }])).toBe(false);
    expect(stack.run("missing", [{ t: "removeNode", node: { owner: "Hud", id: "nope" } }])).toBe(false);
    expect(stack.canUndo.value).toBe(false);
    expect(stack.undo()).toBeNull();
    expect(stack.redo()).toBeNull();
  });

  it("coalesces edits of one key made in quick succession into one step", () => {
    let t = 0;
    const { state, stack } = makeStack(hudFile(), () => t);
    const original = state.file;
    for (let x = 11; x <= 20; x++) {
      stack.run("Move ghost", [move(x)], { coalesce: "ghost.at" });
      t += 50;
    }
    expect(stack.depth).toBe(1);
    stack.undo();
    expect(state.file).toEqual(original);
    stack.redo();
    expect(findNode(state.file, ghost)!.props.at).toEqual(at(20, 42));
  });

  it("does not coalesce after the window, for another key, or after an undo", () => {
    let t = 0;
    const { stack } = makeStack(hudFile(), () => t);
    stack.run("a", [move(11)], { coalesce: "k" });
    t += 1000;
    stack.run("a", [move(12)], { coalesce: "k" });
    expect(stack.depth).toBe(2);
    stack.run("b", [move(13)], { coalesce: "other" });
    expect(stack.depth).toBe(3);
    stack.undo();
    stack.run("a", [move(14)], { coalesce: "other" });
    expect(stack.depth).toBe(3);
  });

  it("a gesture coalesces however long it takes and ends cleanly", () => {
    let t = 0;
    const { state, stack } = makeStack(hudFile(), () => t);
    const original = state.file;
    stack.beginGesture("scrub");
    for (let x = 11; x <= 14; x++) {
      stack.run("Scrub", [move(x)], { coalesce: "scrub" });
      t += 5000;
    }
    stack.endGesture();
    stack.run("Scrub", [move(99)], { coalesce: "scrub" });
    expect(stack.depth).toBe(2);
    stack.undo();
    stack.undo();
    expect(state.file).toEqual(original);
  });

  it("tracks dirty against the saved state, also across undo and redo", () => {
    const { stack } = makeStack();
    expect(stack.dirty.value).toBe(false);
    stack.run("a", [move(11)]);
    expect(stack.dirty.value).toBe(true);
    stack.markClean();
    expect(stack.dirty.value).toBe(false);
    stack.run("b", [move(12)], { coalesce: "k" });
    stack.markClean();
    stack.run("c", [move(13)], { coalesce: "k" });
    expect(stack.depth).toBe(3);
    expect(stack.dirty.value).toBe(true);
    stack.undo();
    expect(stack.dirty.value).toBe(false);
    stack.undo();
    expect(stack.dirty.value).toBe(true);
    stack.redo();
    expect(stack.dirty.value).toBe(false);
  });

  it("reports every change with the operations that were applied", () => {
    const { stack } = makeStack();
    const seen: Change[] = [];
    const off = stack.onChange((c) => seen.push(c));
    stack.run("Move", [move(11)]);
    stack.undo();
    stack.redo();
    off();
    stack.undo();
    expect(seen.map((c) => c.source)).toEqual(["do", "undo", "redo"]);
    expect(seen[1]!.ops).toEqual([{ t: "setProp", node: ghost, key: "at", value: at(10, 42) }]);
  });

  it("a new command clears the redo list and the history is bounded", () => {
    const { stack } = makeStack();
    stack.run("a", [move(11)]);
    stack.undo();
    expect(stack.canRedo.value).toBe(true);
    stack.run("b", [move(12)]);
    expect(stack.canRedo.value).toBe(false);
    const small = makeStack(hudFile(), () => 0);
    const limited = new CommandStack({ get: () => small.state.file, set: (f) => (small.state.file = f), context: () => ({ registry: TEST_REGISTRY }) }, () => 0, 400, 3);
    for (let x = 11; x < 20; x++) limited.run("m", [move(x)]);
    expect(limited.depth).toBe(3);
  });

  it("labels the next undo and redo", () => {
    const { stack } = makeStack();
    stack.run("Move ghost", [move(11)]);
    expect(stack.undoLabel.value).toBe("Move ghost");
    stack.undo();
    expect(stack.redoLabel.value).toBe("Move ghost");
  });
});
