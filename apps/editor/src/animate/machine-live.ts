/**
 * Finding the transition a running machine took in the file. The runtime compiles the machine's transitions into its own list
 * (it skips any it cannot resolve), so its index is not the AST's. A {@link TransitionSig} names a transition by what it says
 * (from, to, kind of trigger) and how many earlier transitions say the same, which survives the skipping and crosses the
 * `postMessage` boundary to the editor.
 */
import type { Machine } from "@griddle/core";
import { ANY_STATE, type MachineNode } from "@griddle/lang";

/** What names a transition: its ends, its trigger kind, and its place among transitions that share those. */
export interface TransitionSig {
  /** A state name, or `*` for Any. */
  from: string;
  to: string;
  kind: "on" | "when" | "afterEnd" | "afterMs";
  /** How many transitions with the same `from`, `to` and `kind` come before it. */
  nth: number;
}

const KINDS = ["on", "when", "afterEnd", "afterMs"] as const;

/**
 * The signature of the compiled machine's transition `index`, or `null` for `-1` or an index out of range.
 *
 * @example
 * sigOf(runner.machine, runner.machine.lastTransition); // { from: "idle", to: "low", kind: "when", nth: 0 }
 */
export function sigOf(m: Machine, index: number): TransitionSig | null {
  const t = m.transitions[index];
  if (t === undefined) return null;
  const from = t.from < 0 ? ANY_STATE : (m.states[t.from] ?? "");
  const to = m.states[t.to] ?? "";
  const kind = KINDS[t.kind];
  if (kind === undefined) return null;
  let nth = 0;
  for (let i = 0; i < index; i++) {
    const o = m.transitions[i]!;
    if (o.from === t.from && o.to === t.to && o.kind === t.kind) nth++;
  }
  return { from, to, kind, nth };
}

/**
 * The index in the file's machine of the transition a signature names, or `-1`.
 *
 * @example
 * astIndexOf(decl, { from: "idle", to: "low", kind: "when", nth: 0 }); // 1
 */
export function astIndexOf(decl: MachineNode, sig: TransitionSig | null): number {
  if (sig === null) return -1;
  let seen = 0;
  for (let i = 0; i < decl.transitions.length; i++) {
    const t = decl.transitions[i]!;
    if (t.from === sig.from && t.to === sig.to && t.trigger.kind === sig.kind) {
      if (seen === sig.nth) return i;
      seen++;
    }
  }
  return -1;
}

/** True when `x` has the shape of a signature (what arrives from the play frame is checked, not trusted). */
export function isSig(x: unknown): x is TransitionSig {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return typeof o.from === "string" && typeof o.to === "string" && typeof o.kind === "string" && (KINDS as readonly string[]).includes(o.kind) && typeof o.nth === "number" && Number.isInteger(o.nth) && o.nth >= 0;
}