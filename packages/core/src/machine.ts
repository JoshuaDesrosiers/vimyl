/**
 * State machines.
 *
 * Semantics follow the `grd-language` spec: on each tick, trigger transitions (`on`) are
 * tried first in declaration order, then `when` transitions in order, then `after`
 * transitions (`after end`, `after N ms`) in order. The first eligible match wins and at
 * most one transition happens per tick. A transition from `*` (any state) is eligible in
 * every state except its own target.
 *
 * `stepMachine` is the pure core: it only reads the machine, the clock and the view model
 * values the transitions depend on. `MachineRunner` adds the timeline side effects.
 */
import type { Evaluator, PathDep } from "./expr";
import { applyTimeline, restoreTimeline, timelineEnded, type Timeline } from "./timeline";

/** How a transition fires. */
export const TRIGGER = { on: 0, when: 1, afterEnd: 2, afterMs: 3 } as const;

/** A compiled transition. `from` is -1 for any state. */
export interface Transition {
  readonly from: number;
  readonly to: number;
  readonly kind: number;
  /** `on`: the trigger property. */
  readonly source: PathDep | null;
  /** `when`: the condition. */
  readonly when: Evaluator | null;
  /** `afterMs`: the delay. */
  readonly ms: number;
}

/** A compiled machine and its current state. */
export interface Machine {
  readonly name: string;
  readonly states: readonly string[];
  /** Timelines each state plays, by state index. */
  readonly plays: readonly (readonly Timeline[])[];
  readonly transitions: readonly Transition[];
  readonly initial: number;
  /** Current state index. Always a valid index. */
  state: number;
  /** Scene time (ms) the current state was entered. */
  entered: number;
  /** Index of the transition taken last, or -1. */
  lastTransition: number;
  /** Scene time (ms) of the last transition. */
  lastAt: number;
}

/**
 * Creates a machine in its initial state, entered at `now`.
 *
 * @example
 * const m = createMachine({ name, states, plays, transitions, initial: 0 }, 0);
 */
export function createMachine(
  def: Pick<Machine, "name" | "states" | "plays" | "transitions" | "initial">,
  now: number,
): Machine {
  return { ...def, state: def.initial, entered: now, lastTransition: -1, lastAt: now };
}

function eligible(t: Transition, state: number): boolean {
  return t.from === state || (t.from === -1 && t.to !== state);
}

function playsEnded(m: Machine, now: number): boolean {
  const list = m.plays[m.state]!;
  const elapsed = now - m.entered;
  for (let i = 0; i < list.length; i++) {
    if (!timelineEnded(list[i]!, elapsed)) return false;
  }
  return true;
}

/**
 * Finds the transition to take, or -1. Does not change the machine.
 *
 * @example
 * const t = pickTransition(machine, scene.time.now);
 */
export function pickTransition(m: Machine, now: number): number {
  const ts = m.transitions;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i]!;
    if (t.kind === TRIGGER.on && eligible(t, m.state) && t.source!.vm.fired[t.source!.index] === 1) return i;
  }
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i]!;
    if (t.kind === TRIGGER.when && eligible(t, m.state) && t.when!()) return i;
  }
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i]!;
    if (!eligible(t, m.state)) continue;
    if (t.kind === TRIGGER.afterEnd && playsEnded(m, now)) return i;
    if (t.kind === TRIGGER.afterMs && now - m.entered >= t.ms) return i;
  }
  return -1;
}

/**
 * Takes at most one transition. Returns its index, or -1 when none fired.
 *
 * @example
 * if (stepMachine(m, now) >= 0) announce(m.states[m.state]);
 */
export function stepMachine(m: Machine, now: number): number {
  const i = pickTransition(m, now);
  if (i < 0) return -1;
  m.state = m.transitions[i]!.to;
  m.entered = now;
  m.lastTransition = i;
  m.lastAt = now;
  return i;
}

/** Called after a machine changes state. `from` and `to` are state indexes. */
export type StateChangeHandler = (machine: Machine, from: number, to: number) => void;

/**
 * Runs a machine: steps it, applies the timelines of its state, and restores the
 * properties of the state it left.
 *
 * @example
 * const runner = new MachineRunner(machine, (m, from, to) => announce(m.states[to]!));
 * runner.tick(scene.time.now);
 */
export class MachineRunner {
  /** Set when a state's timelines start, so the first tick writes every track. */
  private fresh = true;

  constructor(
    readonly machine: Machine,
    private readonly onChange: StateChangeHandler | null,
    private readonly onRestore: ((tl: Timeline) => void) | null = null,
  ) {}

  /** Steps the machine and applies its timelines for time `now` (ms). */
  tick(now: number): void {
    const m = this.machine;
    const from = m.state;
    if (stepMachine(m, now) >= 0) {
      const old = m.plays[from]!;
      for (let i = 0; i < old.length; i++) {
        restoreTimeline(old[i]!);
        if (this.onRestore !== null) this.onRestore(old[i]!);
      }
      this.fresh = true;
      if (this.onChange !== null) this.onChange(m, from, m.state);
    }
    const list = m.plays[m.state]!;
    const elapsed = now - m.entered;
    const force = this.fresh;
    this.fresh = false;
    for (let i = 0; i < list.length; i++) applyTimeline(list[i]!, elapsed, force);
  }
}
