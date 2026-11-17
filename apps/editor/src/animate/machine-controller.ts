/**
 * The state machine graph's controller: which machine is open, what is selected, and every edit as a command on the document
 * (`replaceMachine` with a machine built by `machine-model.ts`). It also works out the diagnostics shown on nodes and edges.
 *
 * No DOM: the graph and the list view both read its signals and call its methods, so they cannot disagree.
 */
import { batch, computed, effect, signal, type ReadonlySignal } from "@preact/signals-react";
import { ANY_STATE, parse, print, printExpr, validate, type MachineNode, type TransitionTrigger } from "@griddle/lang";
import type { Editor } from "../app/editor";
import type { Doc } from "../model/doc";
import { announce } from "../theme/announce";
import { checkTrigger, type ConditionProblem } from "./condition";
import {
  ANY,
  ENTRY,
  addState,
  addTransition,
  completeLayout,
  freshStateName,
  moveNode,
  moveTransition,
  removeState,
  removeTransition,
  renameState,
  setInitial,
  setPlays,
  updateTransition,
  validStateName,
  type GraphLayout,
  type Pt,
} from "./machine-model";

/** What is selected in the graph: a node (a state, Entry or Any) or an edge (a transition by index). */
export type GraphSelection = { kind: "node"; id: string } | { kind: "edge"; index: number } | null;

/** The diagnostics of a machine, by where they belong. */
export interface MachineProblems {
  /** By state name; Entry carries the machine's own (a missing or double `initial`). */
  nodes: ReadonlyMap<string, readonly ConditionProblem[]>;
  /** By transition index. */
  edges: ReadonlyMap<number, readonly ConditionProblem[]>;
}

const NONE: MachineProblems = { nodes: new Map(), edges: new Map() };

/**
 * Prints the file, parses it again and validates it, so every diagnostic has the position of the text the editor would save, and
 * files them under the state or transition on that line. Plain messages: the node or edge shows them.
 *
 * @example
 * const problems = machineProblems(file, registry, "Hud_Logic");
 */
export function machineProblems(file: Parameters<typeof print>[0], registry: Parameters<typeof print>[1], machine: string): MachineProblems {
  const text = print(file, registry);
  const back = parse(text);
  const decl = back.file.decls.find((d): d is MachineNode => d.kind === "machine" && d.name === machine);
  if (decl === undefined) return NONE;
  const nodes = new Map<string, ConditionProblem[]>();
  const edges = new Map<number, ConditionProblem[]>();
  const add = <K>(map: Map<K, ConditionProblem[]>, key: K, d: { severity: "error" | "warning"; message: string; hint?: string }): void => {
    const p: ConditionProblem = { severity: d.severity, message: d.message, col: null };
    if (d.hint !== undefined) p.hint = d.hint;
    const list = map.get(key);
    if (list === undefined) map.set(key, [p]);
    else if (!list.some((x) => x.message === p.message)) list.push(p);
  };
  for (const d of [...back.diagnostics, ...validate(back.file, registry)]) {
    const line = d.span.line;
    const t = decl.transitions.findIndex((x) => x.span.line === line);
    if (t >= 0) add(edges, t, d);
    else if (decl.states.some((s) => s.span.line === line)) add(nodes, decl.states.find((s) => s.span.line === line)!.name, d);
    else if (decl.initials.some((i) => i.span.line === line) || decl.span.line === line) add(nodes, ENTRY, d);
  }
  return { nodes, edges };
}

/**
 * Drives the state machine graph and its list view.
 *
 * @example
 * const c = new MachineController(editor);
 * const stop = c.start();
 * c.addStateAt({ x: 320, y: 96 });
 */
export class MachineController {
  readonly machines: ReadonlySignal<readonly MachineNode[]>;
  readonly active: ReadonlySignal<MachineNode | null>;
  /** Every node's position: the saved ones and a tidy default for the rest. */
  readonly layout: ReadonlySignal<GraphLayout>;
  readonly selection = signal<GraphSelection>(null);
  /** The transition whose trigger is being edited, or `null`. */
  readonly editing = signal<number | null>(null);
  /** Graph or accessible list. */
  readonly view = signal<"graph" | "list">("graph");
  /** Diagnostics by node and edge, for the open machine. */
  readonly problems: ReadonlySignal<MachineProblems>;
  /** A transition being drawn: from this node, to the given graph point. */
  readonly rubber = signal<{ from: string; to: Pt } | null>(null);
  /** Keyboard way to draw a transition: the node it starts from, until the target is chosen. */
  readonly connectFrom = signal<string | null>(null);

  constructor(private readonly editor: Editor) {
    this.machines = computed(() => {
      const file = editor.doc.value?.file.value;
      return file === undefined ? [] : file.decls.filter((d): d is MachineNode => d.kind === "machine");
    });
    this.active = computed(() => {
      const name = editor.animate.machine.value;
      return this.machines.value.find((m) => m.name === name) ?? null;
    });
    this.layout = computed(() => {
      const m = this.active.value;
      return m === null ? {} : completeLayout(m);
    });
    this.problems = computed(() => {
      const m = this.active.value;
      const doc = editor.doc.value;
      if (m === null || doc === null || doc.readOnly) return NONE;
      return machineProblems(doc.file.value, editor.project.value.registry.value, m.name);
    });
  }

  private get doc(): Doc | null {
    return this.editor.doc.peek();
  }

  /** Keeps the open machine one the file has, and the selection one the machine has. Returns the function that stops it. */
  start(): () => void {
    return effect(() => {
      const list = this.machines.value;
      const name = this.editor.animate.machine.peek();
      if (name === null || !list.some((m) => m.name === name)) this.editor.animate.machine.value = list[0]?.name ?? null;
      const m = list.find((x) => x.name === this.editor.animate.machine.peek());
      const sel = this.selection.peek();
      if (m === undefined) {
        batch(() => {
          if (sel !== null) this.selection.value = null;
          if (this.editing.peek() !== null) this.editing.value = null;
        });
        return;
      }
      if (sel?.kind === "edge" && m.transitions[sel.index] === undefined) this.selection.value = null;
      if (sel?.kind === "node" && sel.id !== ENTRY && sel.id !== ANY && !m.states.some((s) => s.name === sel.id)) this.selection.value = null;
      const ed = this.editing.peek();
      if (ed !== null && m.transitions[ed] === undefined) this.editing.value = null;
    });
  }

  open(name: string): void {
    if (this.machines.peek().some((m) => m.name === name)) {
      batch(() => {
        this.editor.animate.machine.value = name;
        this.selection.value = null;
        this.editing.value = null;
      });
    }
  }

  // ------------------------------------------------------------------ commands

  /** Commits a new version of the open machine as one command. Returns false when the document is read-only or nothing changed. */
  commit(label: string, next: MachineNode, coalesce?: string): boolean {
    const doc = this.doc;
    const cur = this.active.peek();
    if (doc === null || cur === null || next === cur) return false;
    return doc.run(label, [{ t: "replaceMachine", name: cur.name, value: next }], coalesce === undefined ? undefined : { coalesce });
  }

  // ------------------------------------------------------------------ states

  /** Starts drawing a transition from a node with the keyboard: the next node that gets Enter is its target. */
  startConnect(from: string): void {
    this.connectFrom.value = from;
    announce(`Transition from ${from === ANY ? "any state" : from === ENTRY ? "entry" : from}: move to the target state and press Enter. Escape cancels.`);
  }

  /** Asks for a new name for a state. */
  askRename(name: string): void {
    this.editor.ask({
      title: "Rename state",
      label: "State name",
      initial: name,
      confirm: "Rename",
      validate: (v) => (!validStateName(v) ? "Use lowercase letters, digits and underscores, starting with a letter" : v !== name && this.active.peek()?.states.some((s) => s.name === v) ? `There is already a state called ${v}` : null),
      onSubmit: (v) => void this.renameState(name, v),
    });
  }

  /** Adds a state at a graph point (or in the next free spot) and selects it. */
  addStateAt(at?: Pt): string | null {
    const m = this.active.peek();
    if (m === null) return null;
    const name = freshStateName(m);
    const place = at ?? this.freeSpot(m);
    if (!this.commit(`Add state ${name}`, addState(m, name, place))) return null;
    this.selection.value = { kind: "node", id: name };
    announce(`State ${name} added`);
    return name;
  }

  /** The first spot below the lowest state that is not taken. */
  private freeSpot(m: MachineNode): Pt {
    const layout = completeLayout(m);
    let y = 24;
    let x = 128;
    for (const s of m.states) {
      const p = layout[s.name];
      if (p !== undefined && p.y >= y) {
        y = p.y + 112;
        x = p.x;
      }
    }
    return { x, y };
  }

  removeState(name: string): boolean {
    const m = this.active.peek();
    if (m === null) return false;
    if (m.states.length < 2) {
      announce("A machine needs at least one state");
      return false;
    }
    const ok = this.commit(`Remove state ${name}`, removeState(m, name));
    if (ok) {
      this.selection.value = null;
      announce(`State ${name} removed`);
    }
    return ok;
  }

  renameState(from: string, to: string): string | null {
    const m = this.active.peek();
    if (m === null || !validStateName(to)) return "Use lowercase letters, digits and underscores, starting with a letter";
    if (from !== to && m.states.some((s) => s.name === to)) return `There is already a state called ${to}`;
    if (this.commit(`Rename state ${from} to ${to}`, renameState(m, from, to))) {
      this.selection.value = { kind: "node", id: to };
      announce(`State renamed to ${to}`);
    }
    return null;
  }

  setInitial(name: string): boolean {
    const m = this.active.peek();
    if (m === null) return false;
    const ok = this.commit(`Initial state ${name}`, setInitial(m, name));
    if (ok) announce(`${name} is the initial state`);
    return ok;
  }

  setPlays(state: string, timelines: readonly string[]): boolean {
    const m = this.active.peek();
    return m !== null && this.commit(`Timelines of ${state}`, setPlays(m, state, timelines));
  }

  /** Moves a node to a point, snapped. During a drag pass the gesture key, so the whole drag is one undo step. */
  moveNodeTo(id: string, to: Pt, coalesce?: string): boolean {
    const m = this.active.peek();
    return m !== null && this.commit(`Move ${id === ENTRY ? "Entry" : id === ANY ? "Any state" : id}`, moveNode(m, id, to), coalesce);
  }

  /** Moves a node by whole grid steps (the arrow keys). */
  nudge(id: string, dx: number, dy: number): boolean {
    const p = this.layout.peek()[id];
    return p !== undefined && this.moveNodeTo(id, { x: p.x + dx, y: p.y + dy }, `nudge:${id}`);
  }

  // ------------------------------------------------------------------ transitions

  /**
   * Draws a transition: from a state, Any, or Entry (which only sets the initial state) to a state. A new transition starts as
   * `when false`, which never fires, and its trigger editor opens so it is set at once.
   */
  connect(from: string, to: string): boolean {
    const m = this.active.peek();
    if (m === null || to === ENTRY || to === ANY) return false;
    if (from === ENTRY) return this.setInitial(to);
    const src = from === ANY ? ANY_STATE : from;
    const { machine, index } = addTransition(m, src, to);
    if (index < 0 || !this.commit(`Add transition ${src} to ${to}`, machine)) return false;
    batch(() => {
      this.selection.value = { kind: "edge", index };
      this.editing.value = index;
    });
    announce(`Transition from ${from === ANY ? "any state" : from} to ${to} added. Set its trigger.`);
    return true;
  }

  /** Changes a transition's trigger. */
  setTrigger(index: number, trigger: TransitionTrigger): boolean {
    const m = this.active.peek();
    return m !== null && this.commit("Edit transition", updateTransition(m, index, { trigger }));
  }

  /** Changes a transition's ends. */
  setEnds(index: number, ends: { from?: string; to?: string }): boolean {
    const m = this.active.peek();
    return m !== null && this.commit("Edit transition", updateTransition(m, index, ends));
  }

  removeTransition(index: number): boolean {
    const m = this.active.peek();
    if (m === null) return false;
    const ok = this.commit("Remove transition", removeTransition(m, index));
    if (ok) {
      batch(() => {
        this.selection.value = null;
        this.editing.value = null;
      });
      announce("Transition removed");
    }
    return ok;
  }

  /** Moves a transition earlier or later among those that leave the same node; the selection follows it. */
  reorder(index: number, dir: 1 | -1): boolean {
    const m = this.active.peek();
    if (m === null) return false;
    const r = moveTransition(m, index, dir);
    if (!this.commit("Reorder transitions", r.machine)) return false;
    if (this.selection.peek()?.kind === "edge") this.selection.value = { kind: "edge", index: r.index };
    if (this.editing.peek() === index) this.editing.value = r.index;
    announce(`Transition moved to place ${this.orderOf(r.index)}`);
    return true;
  }

  private orderOf(index: number): number {
    const m = this.active.peek();
    const t = m?.transitions[index];
    if (m === null || t === undefined) return 0;
    return m.transitions.slice(0, index + 1).filter((x) => x.from === t.from).length;
  }

  /** Checks a trigger in place (the real validator on the file with it applied). */
  check(index: number, trigger: TransitionTrigger): ConditionProblem[] {
    const doc = this.doc;
    const m = this.active.peek();
    if (doc === null || m === null) return [];
    return checkTrigger(doc.file.peek(), this.editor.project.peek().registry.peek(), m.name, index, trigger);
  }

  /** The label of a transition: `Player.hp < 25`, `on Player.isHurt`, `after end`, `after 500 ms`. */
  static triggerLabel(t: TransitionTrigger): string {
    switch (t.kind) {
      case "when":
        return printExpr(t.expr);
      case "on":
        return `on ${t.path.segments.join(".")}`;
      case "afterEnd":
        return "after end";
      case "afterMs":
        return `after ${t.ms}ms`;
    }
  }

  /** The words a screen reader says for an edge: `idle to low, when Player.hp < 25, order 2`. */
  describeEdge(index: number): string {
    const m = this.active.peek();
    const t = m?.transitions[index];
    if (m === null || t === undefined) return "transition";
    const from = t.from === ANY_STATE ? "any state" : t.from;
    const trig = t.trigger.kind === "when" ? `when ${MachineController.triggerLabel(t.trigger)}` : MachineController.triggerLabel(t.trigger);
    return `Transition ${from} to ${t.to}, ${trig}, order ${this.orderOf(index)}`;
  }
}
