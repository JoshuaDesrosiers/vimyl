import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TRIGGER, type Machine, type Transition } from "@griddle/core";
import { ANY_STATE, type MachineNode, type TransitionNode } from "@griddle/lang";
import { hudFile } from "../model/test-ops";
import { parseFromFrame } from "../play/protocol";
import { astIndexOf, isSig, sigOf, type TransitionSig } from "./machine-live";

const decl = (): MachineNode => hudFile().decls.find((d): d is MachineNode => d.kind === "machine")!;
const KIND = { on: TRIGGER.on, when: TRIGGER.when, afterEnd: TRIGGER.afterEnd, afterMs: TRIGGER.afterMs } as const;

/** What the runtime compiles from a machine declaration, with the transitions at `skip` left out (it skips ones it cannot resolve). */
function compiled(m: MachineNode, skip: ReadonlySet<number> = new Set()): Machine {
  const states = m.states.map((s) => s.name);
  const transitions: Transition[] = [];
  m.transitions.forEach((t: TransitionNode, i) => {
    if (skip.has(i)) return;
    transitions.push({ from: t.from === ANY_STATE ? -1 : states.indexOf(t.from), to: states.indexOf(t.to), kind: KIND[t.trigger.kind], source: null, when: null, ms: 0 });
  });
  return { name: m.name, states, plays: states.map(() => []), transitions, initial: 0, state: 0, entered: 0, lastTransition: -1, lastAt: 0 };
}

describe("transition signatures", () => {
  it("name a compiled transition by what it says and map back to the file's transition", () => {
    const m = decl();
    const c = compiled(m);
    c.transitions.forEach((_, i) => {
      const sig = sigOf(c, i)!;
      expect(astIndexOf(m, sig)).toBe(i);
    });
    expect(sigOf(c, 0)).toEqual({ from: "*", to: "hurt", kind: "on", nth: 0 });
    expect(sigOf(c, 1)).toEqual({ from: "idle", to: "low", kind: "when", nth: 0 });
  });

  it("survive the runtime skipping transitions it could not compile", () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.nat(3), { maxLength: 3 }), (skipped) => {
        const m = decl();
        const skip = new Set(skipped);
        const c = compiled(m, skip);
        const fileIndexes = m.transitions.map((_, i) => i).filter((i) => !skip.has(i));
        c.transitions.forEach((_, ci) => expect(astIndexOf(m, sigOf(c, ci))).toBe(fileIndexes[ci]));
      }),
    );
  });

  it("count transitions that say the same thing", () => {
    const m = decl();
    const twin = { ...m, transitions: [...m.transitions, m.transitions[1]!] };
    const c = compiled(twin);
    expect(sigOf(c, 4)).toMatchObject({ nth: 1 });
    expect(astIndexOf(twin, sigOf(c, 4))).toBe(4);
    expect(astIndexOf(twin, sigOf(c, 1))).toBe(1);
  });

  it("no transition, an index out of range, or a signature the file does not have gives nothing", () => {
    const m = decl();
    const c = compiled(m);
    expect(sigOf(c, -1)).toBeNull();
    expect(sigOf(c, 99)).toBeNull();
    expect(astIndexOf(m, null)).toBe(-1);
    expect(astIndexOf(m, { from: "idle", to: "nowhere", kind: "when", nth: 0 })).toBe(-1);
    expect(astIndexOf(m, { from: "idle", to: "low", kind: "when", nth: 3 })).toBe(-1);
  });

  it("isSig accepts exactly the right shape", () => {
    expect(isSig({ from: "a", to: "b", kind: "when", nth: 0 })).toBe(true);
    for (const bad of [null, 3, "x", {}, { from: "a", to: "b", kind: "nope", nth: 0 }, { from: "a", to: "b", kind: "on", nth: -1 }, { from: "a", to: "b", kind: "on", nth: 1.5 }, { from: 1, to: "b", kind: "on", nth: 0 }]) expect(isSig(bad)).toBe(false);
    fc.assert(fc.property(fc.anything(), (x) => void isSig(x)));
  });
});

describe("the state message of the play frame", () => {
  it("carries the transition when it is well formed, and drops a malformed one without losing the state", () => {
    const sig: TransitionSig = { from: "*", to: "hurt", kind: "on", nth: 0 };
    expect(parseFromFrame({ t: "state", machine: "M", state: "hurt", transition: sig })).toEqual({ t: "state", machine: "M", state: "hurt", transition: sig });
    expect(parseFromFrame({ t: "state", machine: "M", state: "hurt" })).toEqual({ t: "state", machine: "M", state: "hurt" });
    expect(parseFromFrame({ t: "state", machine: "M", state: "hurt", transition: { from: 3 } })).toEqual({ t: "state", machine: "M", state: "hurt" });
    expect(parseFromFrame({ t: "state", machine: 1, state: "hurt" })).toBeNull();
  });
});