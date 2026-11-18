import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ANY_STATE, hasErrors, parse, print, stripSpans, validate, type FileNode, type MachineNode } from "@griddle/lang";
import { applyOps } from "../model/ops";
import { HUD_TEXT, TEST_REGISTRY, hudFile } from "../model/test-ops";
import {
  ANY,
  ENTRY,
  SNAP,
  addState,
  addTransition,
  boxesOf,
  completeLayout,
  defaultTrigger,
  edgesOf,
  freshStateName,
  isLayoutComment,
  laneOffset,
  layoutComment,
  moveNode,
  moveTransition,
  orderOf,
  parseLayout,
  removeState,
  removeTransition,
  renameState,
  routeEdge,
  setInitial,
  setPlays,
  snapPoint,
  updateTransition,
  validStateName,
  withLayout,
  type Box,
  type GraphLayout,
} from "./machine-model";

const machineOf = (file: FileNode): MachineNode => file.decls.find((d): d is MachineNode => d.kind === "machine")!;
const hud = (): MachineNode => machineOf(hudFile());

/** A file with `m` in place of its machine. */
function withMachine(file: FileNode, m: MachineNode): FileNode {
  return { ...file, decls: file.decls.map((d) => (d.kind === "machine" ? m : d)) };
}

const arbLayout: fc.Arbitrary<GraphLayout> = fc.dictionary(fc.oneof(fc.constantFrom("idle", "low", "hurt", ENTRY, ANY), fc.string({ minLength: 1, maxLength: 6 })), fc.record({ x: fc.integer({ min: 0, max: 900 }), y: fc.integer({ min: 0, max: 600 }) }), { maxKeys: 6 });

describe("the layout comment", () => {
  it("round trips any layout and goes last among the machine's comments", () => {
    fc.assert(
      fc.property(arbLayout, (layout) => {
        const m = { ...hud(), trailingComments: ["// keep me"] };
        const out = withLayout(m, layout);
        expect(parseLayout(out)).toEqual(layout);
        expect(out.trailingComments[0]).toBe("// keep me");
        if (Object.keys(layout).length > 0) expect(isLayoutComment(out.trailingComments[out.trailingComments.length - 1]!)).toBe(true);
        else expect(out.trailingComments).toEqual(["// keep me"]);
        // Setting it again replaces it: never two layout comments.
        expect(withLayout(out, layout)).toBe(out);
        expect(withLayout(withLayout(out, { a: { x: 1, y: 2 } }), layout).trailingComments.filter(isLayoutComment).length).toBeLessThanOrEqual(1);
      }),
    );
  });

  it("survives printing and parsing the file, and the printer keeps it byte for byte", () => {
    fc.assert(
      fc.property(arbLayout, (layout) => {
        const file = withMachine(hudFile(), withLayout(hud(), layout));
        const text = print(file, TEST_REGISTRY);
        const back = parse(text);
        expect(hasErrors(back.diagnostics)).toBe(false);
        expect(parseLayout(machineOf(back.file))).toEqual(layout);
        expect(print(back.file, TEST_REGISTRY)).toBe(text);
        expect(stripSpans(machineOf(back.file))).toEqual(stripSpans(machineOf(file)));
        expect(validate(back.file, TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
      }),
      { numRuns: 60 },
    );
  });

  it("a damaged comment is ignored, never thrown at", () => {
    const base = hud();
    for (const bad of ["// @editor", "// @editor {", "// @editor []", "// @editor 5", '// @editor {"idle":[1]}', '// @editor {"idle":["a","b"]}', '// @editor {"idle":[1,2],"low":null}']) {
      const m = { ...base, trailingComments: [bad] };
      expect(() => parseLayout(m)).not.toThrow();
    }
    expect(parseLayout({ ...base, trailingComments: ['// @editor {"idle":[1,2],"low":null,"x":["a",2]}'] })).toEqual({ idle: { x: 1, y: 2 } });
    expect(parseLayout({ ...base, trailingComments: ["// something else"] })).toEqual({});
  });

  it("the example machine has no layout until someone moves a state, and then the file text names it", () => {
    expect(parseLayout(hud())).toEqual({});
    expect(HUD_TEXT).not.toContain("@editor");
    expect(layoutComment({ b: { x: 1, y: 2 }, a: { x: 3, y: 4 } })).toBe('// @editor {"a":[3,4],"b":[1,2]}');
  });
});

describe("completeLayout", () => {
  it("gives every state and both meta nodes a position, never two states in one place, and honors saved positions", () => {
    const m = hud();
    const layout = completeLayout(m);
    for (const s of m.states) expect(layout[s.name]).toBeDefined();
    expect(layout[ENTRY]).toBeDefined();
    expect(layout[ANY]).toBeDefined();
    const at = new Set(m.states.map((s) => `${layout[s.name]!.x},${layout[s.name]!.y}`));
    expect(at.size).toBe(m.states.length);
    // The initial state is in the first column, to the right of Entry.
    expect(layout[m.initials[0]!.name]!.x).toBeGreaterThan(layout[ENTRY]!.x);
    const saved = { idle: { x: 400, y: 400 } };
    expect(completeLayout(withLayout(m, saved)).idle).toEqual({ x: 400, y: 400 });
  });

  it("is a pure function of the machine", () => {
    expect(completeLayout(hud())).toEqual(completeLayout(hud()));
  });
});

describe("routeEdge", () => {
  const arbBox = fc.record({ x: fc.integer({ min: 0, max: 600 }), y: fc.integer({ min: 0, max: 400 }), w: fc.integer({ min: 40, max: 140 }), h: fc.integer({ min: 28, max: 90 }) });
  const onBorder = (p: { x: number; y: number }, b: Box): boolean => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h && (p.x === b.x || p.x === b.x + b.w || p.y === b.y || p.y === b.y + b.h);

  it("is orthogonal, made of integers, and runs from one box's border to the other's", () => {
    fc.assert(
      fc.property(arbBox, arbBox, fc.nat(5), (a, b, lane) => {
        fc.pre(a.x !== b.x || a.y !== b.y);
        // Boxes that overlap in both directions have no side to leave from; the editor keeps states apart.
        fc.pre(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
        const pts = routeEdge(a, b, lane);
        expect(pts.length).toBeGreaterThanOrEqual(2);
        for (const p of pts) expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
        for (let i = 1; i < pts.length; i++) expect(pts[i]!.x === pts[i - 1]!.x || pts[i]!.y === pts[i - 1]!.y).toBe(true);
        expect(onBorder(pts[0]!, a)).toBe(true);
        expect(onBorder(pts[pts.length - 1]!, b)).toBe(true);
        // No zero-length segments: the arrowhead needs a direction.
        for (let i = 1; i < pts.length; i++) expect(pts[i]!.x !== pts[i - 1]!.x || pts[i]!.y !== pts[i - 1]!.y).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("a self loop leaves and returns on the top of the box", () => {
    const a = { x: 100, y: 100, w: 136, h: 44 };
    for (const lane of [0, 1, 2]) {
      const pts = routeEdge(a, a, lane);
      expect(pts).toHaveLength(4);
      expect(pts[0]!.y).toBe(a.y);
      expect(pts[3]!.y).toBe(a.y);
      expect(pts[1]!.y).toBeLessThan(a.y);
      for (let i = 1; i < pts.length; i++) expect(pts[i]!.x === pts[i - 1]!.x || pts[i]!.y === pts[i - 1]!.y).toBe(true);
    }
  });

  it("parallel edges get different lanes", () => {
    expect([0, 1, 2, 3, 4].map(laneOffset)).toEqual([0, 20, -20, 40, -40]);
    const a = { x: 0, y: 0, w: 100, h: 60 };
    const b = { x: 200, y: 0, w: 100, h: 60 };
    expect(new Set([0, 1, 2].map((l) => JSON.stringify(routeEdge(a, b, l)))).size).toBe(3);
  });
});

describe("edgesOf", () => {
  it("has the Entry arrow, one edge per transition with its order, and every route inside the layout's boxes", () => {
    const m = hud();
    const layout = completeLayout(m);
    const edges = edgesOf(m, layout);
    expect(edges.filter((e) => e.index === -1)).toHaveLength(1);
    expect(edges.filter((e) => e.index >= 0)).toHaveLength(m.transitions.length);
    const boxes = boxesOf(m, layout);
    expect(boxes.has(ANY)).toBe(true);
    for (const e of edges) {
      expect(boxes.has(e.from) && boxes.has(e.to)).toBe(true);
      expect(Number.isInteger(e.label.x) && Number.isInteger(e.label.y)).toBe(true);
    }
    // `*` transitions leave Any; the others leave their state.
    for (const e of edges.filter((x) => x.index >= 0)) expect(e.from).toBe(m.transitions[e.index]!.from === ANY_STATE ? ANY : m.transitions[e.index]!.from);
  });

  it("orders the transitions of each source from 1, in file order", () => {
    const m = hud();
    const seen = new Map<string, number>();
    m.transitions.forEach((t, i) => {
      const n = (seen.get(t.from) ?? 0) + 1;
      seen.set(t.from, n);
      expect(orderOf(m, i)).toBe(n);
    });
    expect(orderOf(m, 99)).toBe(0);
  });

  it("hides the Any node when no transition uses it", () => {
    const m = hud();
    const none = { ...m, transitions: m.transitions.filter((t) => t.from !== ANY_STATE) };
    expect(boxesOf(none, completeLayout(none)).has(ANY)).toBe(false);
  });
});

describe("state edits", () => {
  it("addState adds one valid state and keeps the machine valid; bad or taken names change nothing", () => {
    const m = hud();
    expect(addState(m, "Bad Name")).toBe(m);
    expect(addState(m, "idle")).toBe(m);
    const next = addState(m, "angry", { x: 301, y: 99 });
    expect(next.states.map((s) => s.name)).toEqual([...m.states.map((s) => s.name), "angry"]);
    expect(parseLayout(next).angry).toEqual({ x: 304, y: 96 });
    const file = withMachine(hudFile(), next);
    expect(validate(file, TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
    // The new state can be reached by nothing yet: a warning, not an error.
    expect(validate(file, TEST_REGISTRY).some((d) => d.code === "grd/machine-unreachable")).toBe(true);
  });

  it("removeState removes the transitions that touch it, moves the initial state if needed, and keeps the last state", () => {
    const m = hud();
    const next = removeState(m, "low");
    expect(next.states.map((s) => s.name)).not.toContain("low");
    expect(next.transitions.every((t) => t.from !== "low" && t.to !== "low")).toBe(true);
    const file = withMachine(hudFile(), next);
    expect(validate(file, TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
    const noInitial = removeState(m, m.initials[0]!.name);
    expect(noInitial.initials).toHaveLength(1);
    expect(noInitial.states.some((s) => s.name === noInitial.initials[0]!.name)).toBe(true);
    const one = { ...m, states: [m.states[0]!], transitions: [] };
    expect(removeState(one, one.states[0]!.name)).toBe(one);
    expect(removeState(m, "nope")).toBe(m);
  });

  it("removeState drops the state's saved position", () => {
    const m = withLayout(hud(), { idle: { x: 8, y: 8 }, low: { x: 16, y: 16 } });
    expect(parseLayout(removeState(m, "low"))).toEqual({ idle: { x: 8, y: 8 } });
  });

  it("renameState renames every mention and keeps the file valid", () => {
    const m = withLayout(hud(), { low: { x: 8, y: 8 } });
    const next = renameState(m, "low", "weak");
    expect(next.states.map((s) => s.name)).toContain("weak");
    expect(JSON.stringify(next.transitions.map((t) => [t.from, t.to]))).not.toContain('"low"');
    expect(parseLayout(next)).toEqual({ weak: { x: 8, y: 8 } });
    expect(validate(withMachine(hudFile(), next), TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
    expect(renameState(m, "low", "idle")).toBe(m);
    expect(renameState(m, "low", "Low!")).toBe(m);
    expect(renameState(m, "nope", "x")).toBe(m);
  });

  it("setInitial and setPlays change only what they say", () => {
    const m = hud();
    expect(setInitial(m, m.initials[0]!.name)).toBe(m);
    expect(setInitial(m, "nope")).toBe(m);
    expect(setInitial(m, "hurt").initials.map((i) => i.name)).toEqual(["hurt"]);
    expect(setPlays(m, "idle", ["idle_float"])).toBe(m);
    const next = setPlays(m, "idle", ["hurt_flash", "low_blink"]);
    expect(next.states.find((s) => s.name === "idle")!.plays.map((p) => p.name)).toEqual(["hurt_flash", "low_blink"]);
    expect(setPlays(m, "nope", [])).toBe(m);
    expect(validate(withMachine(hudFile(), next), TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
  });

  it("freshStateName and validStateName", () => {
    const m = hud();
    expect(freshStateName(m)).toBe("state");
    expect(freshStateName(addState(m, "state"))).toBe("state_2");
    expect(["idle", "a_1"].every(validStateName)).toBe(true);
    expect(["Idle", "1a", "", "a b", "a-b"].some(validStateName)).toBe(false);
  });
});

describe("transition edits", () => {
  it("addTransition goes after the last one that leaves the same node, and its default never fires", () => {
    const m = hud();
    const { machine, index } = addTransition(m, "idle", "hurt");
    expect(index).toBe(m.transitions.map((t) => t.from).lastIndexOf("idle") + 1);
    expect(machine.transitions[index]!.trigger.kind).toBe("when");
    expect(defaultTrigger()).toMatchObject({ kind: "when", expr: { kind: "bool", value: false } });
    expect(validate(withMachine(hudFile(), machine), TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
    expect(addTransition(m, "nope", "idle")).toEqual({ machine: m, index: -1 });
    expect(addTransition(m, "idle", "nope")).toEqual({ machine: m, index: -1 });
    expect(addTransition(m, ANY_STATE, "idle").index).toBeGreaterThanOrEqual(0);
  });

  it("updateTransition and removeTransition", () => {
    const m = hud();
    expect(updateTransition(m, 0, {})).toBe(m);
    expect(updateTransition(m, 99, { to: "idle" })).toBe(m);
    expect(updateTransition(m, 0, { to: "nope" })).toBe(m);
    const next = updateTransition(m, 1, { trigger: { kind: "afterMs", ms: 250 } });
    expect(next.transitions[1]!.trigger).toEqual({ kind: "afterMs", ms: 250 });
    expect(removeTransition(m, 99)).toBe(m);
    expect(removeTransition(m, 0).transitions).toHaveLength(m.transitions.length - 1);
  });

  it("moveTransition swaps with the neighbour that leaves the same node, and only that", () => {
    const base = addTransition(addTransition(hud(), "idle", "hurt").machine, "idle", "idle").machine;
    const idle = base.transitions.map((t, i) => [t, i] as const).filter(([t]) => t.from === "idle");
    expect(idle.length).toBe(3);
    const [first, second] = [idle[0]![1], idle[1]![1]];
    const moved = moveTransition(base, first, 1);
    expect(moved.index).toBe(second);
    expect(moved.machine.transitions[second]).toBe(base.transitions[first]);
    expect(moved.machine.transitions[first]).toBe(base.transitions[second]);
    // The first of a group cannot move up, the last cannot move down.
    expect(moveTransition(base, first, -1)).toEqual({ machine: base, index: first });
    expect(moveTransition(base, idle[2]![1], 1)).toEqual({ machine: base, index: idle[2]![1] });
    // The order badge follows.
    expect(orderOf(moved.machine, second)).toBe(2);
  });

  it("any sequence of edits keeps the machine free of errors and moveTransition keeps the same transitions", () => {
    const names = ["idle", "low", "hurt", "angry", "calm"];
    const arbEdit = fc.oneof(
      fc.record({ k: fc.constant("addState" as const), name: fc.constantFrom("angry", "calm", "Bad!") }),
      fc.record({ k: fc.constant("removeState" as const), name: fc.constantFrom(...names) }),
      fc.record({ k: fc.constant("addTransition" as const), from: fc.constantFrom(...names, ANY_STATE), to: fc.constantFrom(...names) }),
      fc.record({ k: fc.constant("removeTransition" as const), i: fc.nat(8) }),
      fc.record({ k: fc.constant("moveTransition" as const), i: fc.nat(8), dir: fc.constantFrom(1 as const, -1 as const) }),
      fc.record({ k: fc.constant("renameState" as const), from: fc.constantFrom(...names), to: fc.constantFrom("angry", "calm", "fresh") }),
      fc.record({ k: fc.constant("setInitial" as const), name: fc.constantFrom(...names) }),
      fc.record({ k: fc.constant("moveNode" as const), id: fc.constantFrom(...names, ENTRY, ANY), x: fc.integer({ min: -20, max: 700 }), y: fc.integer({ min: -20, max: 500 }) }),
    );
    fc.assert(
      fc.property(fc.array(arbEdit, { maxLength: 14 }), (edits) => {
        let m = hud();
        for (const e of edits) {
          switch (e.k) {
            case "addState":
              m = addState(m, e.name);
              break;
            case "removeState":
              m = removeState(m, e.name);
              break;
            case "addTransition":
              m = addTransition(m, e.from, e.to).machine;
              break;
            case "removeTransition":
              m = removeTransition(m, e.i);
              break;
            case "moveTransition": {
              const before = m.transitions.slice().sort((a, b) => (a.from + a.to).localeCompare(b.from + b.to));
              m = moveTransition(m, e.i, e.dir).machine;
              expect(m.transitions.slice().sort((a, b) => (a.from + a.to).localeCompare(b.from + b.to))).toHaveLength(before.length);
              break;
            }
            case "renameState":
              m = renameState(m, e.from, e.to);
              break;
            case "setInitial":
              m = setInitial(m, e.name);
              break;
            case "moveNode":
              m = moveNode(m, e.id, { x: e.x, y: e.y });
              break;
          }
        }
        const file = withMachine(hudFile(), m);
        const text = print(file, TEST_REGISTRY);
        const back = parse(text);
        expect(hasErrors(back.diagnostics)).toBe(false);
        expect(validate(back.file, TEST_REGISTRY).filter((d) => d.severity === "error")).toEqual([]);
        expect(print(back.file, TEST_REGISTRY)).toBe(text);
        // The layout comment never doubles.
        expect(m.trailingComments.filter(isLayoutComment).length).toBeLessThanOrEqual(1);
        // Every state keeps a box; positions are whole snapped numbers.
        const layout = completeLayout(m);
        for (const s of m.states) expect(layout[s.name]).toBeDefined();
        for (const p of Object.values(parseLayout(m))) expect(Math.abs(p.x % SNAP) === 0 && Math.abs(p.y % SNAP) === 0).toBe(true);
      }),
      { numRuns: 150 },
    );
  });
});

describe("snapPoint and moveNode", () => {
  it("snaps to the grid anywhere, negative positions included (the canvas is infinite)", () => {
    fc.assert(
      fc.property(fc.integer({ min: -500, max: 900 }), fc.integer({ min: -500, max: 900 }), (x, y) => {
        const p = snapPoint({ x, y });
        expect(Math.abs(p.x % SNAP)).toBe(0);
        expect(Math.abs(p.y % SNAP)).toBe(0);
        expect(Math.abs(p.x - x)).toBeLessThanOrEqual(SNAP / 2);
        expect(Math.abs(p.y - y)).toBeLessThanOrEqual(SNAP / 2);
      }),
    );
  });

  it("moving a node to where it is changes nothing once positions are saved", () => {
    const m = moveNode(hud(), "idle", { x: 200, y: 96 });
    expect(moveNode(m, "idle", { x: 203, y: 98 })).toBe(m);
    expect(parseLayout(m).idle).toEqual({ x: 200, y: 96 });
    expect(Object.keys(parseLayout(m)).sort()).toEqual([ANY, ENTRY, "hurt", "idle", "low"].sort());
  });
});

describe("edits as operations", () => {
  it("replaceMachine applies an edit and its inverse restores the file", () => {
    const file = hudFile();
    const m = machineOf(file);
    const edited = addTransition(addState(m, "angry"), "idle", "angry").machine;
    const r = applyOps(file, [{ t: "replaceMachine", name: m.name, value: edited }])!;
    expect(machineOf(r.file)).toBe(edited);
    expect(applyOps(r.file, r.inverse)!.file).toEqual(file);
  });
});
