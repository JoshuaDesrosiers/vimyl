/**
 * Pure model of the state machine graph: the layout saved in the file, where boxes and edges go, and the edits (add and remove
 * states, draw and reorder transitions) as new `MachineNode`s. Nothing here touches the DOM or the document.
 *
 * Positions are editor metadata. They live in one trailing comment of the machine block, `// @editor {"idle":[40,32]}`, which the
 * printer keeps with the machine's other comments, so the file stays plain `.grd`, diffs cleanly and still parses without the editor.
 */
import { ANY_STATE, ZERO_SPAN, type MachineNode, type StateNode, type TransitionNode, type TransitionTrigger } from "@griddle/lang";

/** A point in graph pixels. */
export interface Pt {
  x: number;
  y: number;
}

/** A rectangle in graph pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The id of the Entry meta node (which points at the initial state). */
export const ENTRY = "@entry";
/** The id of the Any state meta node (the source of `*` transitions). */
export const ANY = "@any";

/** Where each node of the graph sits: a state name, {@link ENTRY} or {@link ANY}. */
export type GraphLayout = Readonly<Record<string, Pt>>;

/** The grid positions snap to, in graph pixels. */
export const SNAP = 8;
/** Width of a state box. */
export const STATE_W = 136;
const META_W = 72;
const META_H = 28;
const MARKER = "@editor";

// ------------------------------------------------------------------ the layout comment

/** True when a comment line is the layout comment. */
export function isLayoutComment(c: string): boolean {
  return /^\/\/\s*@editor\b/.test(c);
}

/**
 * Reads the layout comment of a machine. Entries that are not a pair of finite integers are ignored, so a hand-edited or damaged comment
 * never breaks the editor; `{}` is returned when there is no comment.
 *
 * @example
 * parseLayout(machine); // { idle: { x: 40, y: 32 } }
 */
export function parseLayout(m: MachineNode): GraphLayout {
  const line = m.trailingComments.find(isLayoutComment);
  if (line === undefined) return {};
  const text = line.replace(/^\/\/\s*@editor\s*/, "");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return {};
  }
  const out: Record<string, Pt> = {};
  if (typeof json !== "object" || json === null || Array.isArray(json)) return out;
  for (const [k, v] of Object.entries(json)) {
    if (Array.isArray(v) && v.length === 2 && Number.isFinite(v[0]) && Number.isFinite(v[1])) out[k] = { x: Math.round(v[0] as number), y: Math.round(v[1] as number) };
  }
  return out;
}

/** The text of the layout comment for a layout: names in a stable order, one line. */
export function layoutComment(layout: GraphLayout): string {
  const keys = Object.keys(layout).sort();
  const body = keys.map((k) => `${JSON.stringify(k)}:[${layout[k]!.x},${layout[k]!.y}]`).join(",");
  return `// ${MARKER} {${body}}`;
}

/**
 * The machine with its layout comment set to `layout` (added, replaced, or removed when the layout is empty). The machine's other
 * trailing comments are untouched and the layout comment goes last.
 *
 * @example
 * const moved = withLayout(m, { ...parseLayout(m), idle: { x: 48, y: 32 } });
 */
export function withLayout(m: MachineNode, layout: GraphLayout): MachineNode {
  const others = m.trailingComments.filter((c) => !isLayoutComment(c));
  const trailingComments = Object.keys(layout).length === 0 ? others : [...others, layoutComment(layout)];
  const same = trailingComments.length === m.trailingComments.length && trailingComments.every((c, i) => c === m.trailingComments[i]);
  return same ? m : { ...m, trailingComments };
}

// ------------------------------------------------------------------ geometry

const snap = (n: number): number => Math.round(n / SNAP) * SNAP;

/** The box of a node at a position. A state is as tall as the timelines it plays; Entry and Any are small. */
export function boxAt(m: MachineNode, id: string, at: Pt): Box {
  if (id === ENTRY || id === ANY) return { x: at.x, y: at.y, w: META_W, h: META_H };
  const s = m.states.find((x) => x.name === id);
  const lines = Math.max(1, s?.plays.length ?? 1);
  return { x: at.x, y: at.y, w: STATE_W, h: 28 + lines * 16 };
}

/**
 * A position for every node: the saved ones, and for the rest a tidy default. States are placed in columns by their distance from
 * the initial state (a breadth-first walk of the transitions), Entry and Any on the left.
 *
 * @example
 * const layout = completeLayout(machine); // saved positions win
 */
export function completeLayout(m: MachineNode, saved: GraphLayout = parseLayout(m)): GraphLayout {
  const out: Record<string, Pt> = {};
  const layer = new Map<string, number>();
  const initial = m.initials[0]?.name ?? m.states[0]?.name;
  const queue: string[] = [];
  if (initial !== undefined && m.states.some((s) => s.name === initial)) {
    layer.set(initial, 0);
    queue.push(initial);
  }
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const t of m.transitions) {
      if (t.from === cur && !layer.has(t.to) && m.states.some((s) => s.name === t.to)) {
        layer.set(t.to, layer.get(cur)! + 1);
        queue.push(t.to);
      }
    }
  }
  // A state nothing leads to gets a column of its own after the others.
  let last = Math.max(-1, ...layer.values());
  for (const s of m.states) if (!layer.has(s.name)) layer.set(s.name, ++last);
  const rows = new Map<number, number>();
  for (const s of m.states) {
    const l = layer.get(s.name)!;
    const row = rows.get(l) ?? 0;
    rows.set(l, row + 1);
    out[s.name] = saved[s.name] ?? { x: 128 + l * 280, y: 24 + row * 112 };
  }
  const first = out[initial ?? ""] ?? { x: 128, y: 24 };
  out[ENTRY] = saved[ENTRY] ?? { x: 16, y: snap(first.y) };
  out[ANY] = saved[ANY] ?? { x: 16, y: snap(first.y + 112) };
  return out;
}

/** The boxes of every node of the graph. */
export function boxesOf(m: MachineNode, layout: GraphLayout): Map<string, Box> {
  const out = new Map<string, Box>();
  out.set(ENTRY, boxAt(m, ENTRY, layout[ENTRY] ?? { x: 16, y: 24 }));
  const anyUsed = m.transitions.some((t) => t.from === ANY_STATE);
  if (anyUsed) out.set(ANY, boxAt(m, ANY, layout[ANY] ?? { x: 16, y: 136 }));
  for (const s of m.states) out.set(s.name, boxAt(m, s.name, layout[s.name] ?? { x: 128, y: 24 }));
  return out;
}

/** A whole snapped position (what dragging and arrow keys produce). */
export function snapPoint(p: Pt, step = SNAP): Pt {
  // No bound: the canvas is infinite (negative positions are fine).
  return { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
}

/** The offset of the `i`th of several parallel edges: 0, +20, -20, +40, ... so their labels (18 high) do not lie on one another. */
export function laneOffset(i: number): number {
  return i === 0 ? 0 : (i % 2 === 1 ? 1 : -1) * Math.ceil(i / 2) * 20;
}

/**
 * The orthogonal route of an edge from box `a` to box `b`: horizontal segments leave the facing sides, vertical ones the top and
 * bottom, with one bend in the middle. Every point is an integer, the first lies on `a`'s border, the last on `b`'s, and every segment
 * is horizontal or vertical. A self loop goes over the top of the box.
 *
 * @example
 * routeEdge({ x: 0, y: 0, w: 100, h: 44 }, { x: 200, y: 0, w: 100, h: 44 }, 0); // [{ x: 100, y: 22 }, { x: 200, y: 22 }]
 */
export function routeEdge(a: Box, b: Box, lane: number): Pt[] {
  const pts = dedupe(route(a, b, lane));
  if (pts.length >= 2) return pts;
  // Boxes that touch edge to edge leave nothing to draw between them: go out of the right sides and around.
  const ay = a.y + Math.round(a.h / 2);
  const by = b.y + Math.round(b.h / 2);
  const out = Math.max(a.x + a.w, b.x + b.w) + 16;
  return dedupe([{ x: a.x + a.w, y: ay }, { x: out, y: ay }, { x: out, y: by }, { x: b.x + b.w, y: by }]);
}

/** Drops a point that repeats the one before it (boxes that touch leave a bend of no length). */
function dedupe(points: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last === undefined || last.x !== p.x || last.y !== p.y) out.push(p);
  }
  return out;
}

function route(a: Box, b: Box, lane: number): Pt[] {
  const off = laneOffset(lane);
  if (a === b || (a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h)) {
    const x1 = a.x + Math.round(a.w * 0.3);
    const x2 = a.x + Math.round(a.w * 0.7);
    const top = a.y - 14 - Math.abs(off);
    return [{ x: x1, y: a.y }, { x: x1, y: top }, { x: x2, y: top }, { x: x2, y: a.y }];
  }
  const overlapX = a.x < b.x + b.w && b.x < a.x + a.w;
  const clampIn = (v: number, lo: number, hi: number): number => Math.max(lo + 4, Math.min(hi - 4, v));
  if (!overlapX) {
    const right = b.x > a.x;
    const sx = right ? a.x + a.w : a.x;
    const ex = right ? b.x : b.x + b.w;
    const sy = clampIn(a.y + Math.round(a.h / 2) + off, a.y, a.y + a.h);
    const ey = clampIn(b.y + Math.round(b.h / 2) + off, b.y, b.y + b.h);
    if (sy === ey) return [{ x: sx, y: sy }, { x: ex, y: ey }];
    const mx = Math.round((sx + ex) / 2);
    return [{ x: sx, y: sy }, { x: mx, y: sy }, { x: mx, y: ey }, { x: ex, y: ey }];
  }
  const down = b.y > a.y;
  const sy = down ? a.y + a.h : a.y;
  const ey = down ? b.y : b.y + b.h;
  // Leave and arrive inside the overlap of the two boxes when they overlap, so the route is a single vertical line.
  const lo = Math.max(a.x, b.x);
  const hi = Math.min(a.x + a.w, b.x + b.w);
  const mid = Math.round((lo + hi) / 2) + off;
  const sx = hi - lo >= 24 ? clampIn(mid, lo, hi) : clampIn(a.x + Math.round(a.w / 2) + off, a.x, a.x + a.w);
  const ex = hi - lo >= 24 ? sx : clampIn(b.x + Math.round(b.w / 2) + off, b.x, b.x + b.w);
  if (sx === ex) return [{ x: sx, y: sy }, { x: ex, y: ey }];
  const my = Math.round((sy + ey) / 2);
  return [{ x: sx, y: sy }, { x: sx, y: my }, { x: ex, y: my }, { x: ex, y: ey }];
}

/** One edge of the graph as it is drawn. */
export interface EdgeGeom {
  /** The index in `machine.transitions`, or `-1` for the Entry arrow. */
  index: number;
  from: string;
  to: string;
  points: Pt[];
  /** Where the label sits: the middle of the middle segment. */
  label: Pt;
  /** Position among the transitions leaving the same node, from 1 (first match wins), or 0 for the Entry arrow. */
  order: number;
}

/** The middle of a polyline's middle segment. */
export function labelPoint(points: readonly Pt[]): Pt {
  if (points.length < 2) return points[0] ?? { x: 0, y: 0 };
  const i = Math.floor((points.length - 1) / 2);
  const a = points[i]!;
  const b = points[i + 1]!;
  return { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) };
}

/** The node id a transition starts from: a state name, or {@link ANY}. */
export function sourceOf(t: TransitionNode): string {
  return t.from === ANY_STATE ? ANY : t.from;
}

/** The order of transition `index` among those that leave the same node: 1 is tried first. */
export function orderOf(m: MachineNode, index: number): number {
  const t = m.transitions[index];
  if (t === undefined) return 0;
  let n = 0;
  for (let i = 0; i <= index; i++) if (m.transitions[i]!.from === t.from) n++;
  return n;
}

/**
 * Every edge with its route, label point and order, plus the Entry arrow. Edges between the same two nodes (in either direction) get
 * their own lanes. Transitions whose states are missing (a file with errors) are left out.
 *
 * @example
 * const edges = edgesOf(machine, completeLayout(machine));
 */
export function edgesOf(m: MachineNode, layout: GraphLayout): EdgeGeom[] {
  const boxes = boxesOf(m, layout);
  const lanes = new Map<string, number>();
  const out: EdgeGeom[] = [];
  const route = (from: string, to: string, index: number, order: number): void => {
    const a = boxes.get(from);
    const b = boxes.get(to);
    if (a === undefined || b === undefined) return;
    const pair = [from, to].sort().join("|");
    const lane = lanes.get(pair) ?? 0;
    lanes.set(pair, lane + 1);
    const points = routeEdge(a, b, lane);
    out.push({ index, from, to, points, label: labelPoint(points), order });
  };
  const initial = m.initials[0]?.name;
  if (initial !== undefined) route(ENTRY, initial, -1, 0);
  m.transitions.forEach((t, i) => route(sourceOf(t), t.to, i, orderOf(m, i)));
  return out;
}

// ------------------------------------------------------------------ edits

function newState(name: string): StateNode {
  return { kind: "state", name, plays: [], span: ZERO_SPAN, comments: [], trailingComments: [] };
}

/** True for a name the validator accepts for a state (snake_case or a plain word). */
export function validStateName(name: string): boolean {
  return /^[a-z][a-z0-9_]*$/.test(name);
}

/** A state name not in use: `state`, `state_2`, ... */
export function freshStateName(m: MachineNode): string {
  const taken = new Set(m.states.map((s) => s.name));
  if (!taken.has("state")) return "state";
  for (let n = 2; ; n++) if (!taken.has(`state_${n}`)) return `state_${n}`;
}

/**
 * Adds a state with no timelines, at `at` when given. Returns the same machine when the name is invalid or taken. The first state
 * of an empty machine becomes the initial one.
 *
 * @example
 * const next = addState(m, "angry", { x: 360, y: 96 });
 */
export function addState(m: MachineNode, name: string, at?: Pt): MachineNode {
  if (!validStateName(name) || m.states.some((s) => s.name === name)) return m;
  let next: MachineNode = { ...m, states: [...m.states, newState(name)] };
  if (next.initials.length === 0) next = { ...next, initials: [{ name, span: ZERO_SPAN, comments: [] }] };
  return at === undefined ? next : withLayout(next, { ...completeLayout(m), [name]: snapPoint(at) });
}

/**
 * Removes a state and every transition that starts or ends at it. When it was the initial state the first remaining state becomes
 * initial. The last state cannot be removed (a machine needs one), so the machine is returned unchanged then.
 */
export function removeState(m: MachineNode, name: string): MachineNode {
  if (!m.states.some((s) => s.name === name) || m.states.length < 2) return m;
  const states = m.states.filter((s) => s.name !== name);
  const transitions = m.transitions.filter((t) => t.from !== name && t.to !== name);
  const initials = m.initials.some((i) => i.name === name) ? [{ name: states[0]!.name, span: ZERO_SPAN, comments: m.initials[0]?.comments ?? [] }] : m.initials;
  const layout = { ...parseLayout(m) };
  delete layout[name];
  return withLayout({ ...m, states, transitions, initials }, layout);
}

/** Renames a state everywhere it is named: its declaration, the initial line, the transitions and the layout. */
export function renameState(m: MachineNode, from: string, to: string): MachineNode {
  if (from === to || !validStateName(to) || !m.states.some((s) => s.name === from) || m.states.some((s) => s.name === to)) return m;
  const states = m.states.map((s) => (s.name === from ? { ...s, name: to } : s));
  const transitions = m.transitions.map((t) => (t.from === from || t.to === from ? { ...t, from: t.from === from ? to : t.from, to: t.to === from ? to : t.to } : t));
  const initials = m.initials.map((i) => (i.name === from ? { ...i, name: to } : i));
  const layout: Record<string, Pt> = { ...parseLayout(m) };
  if (layout[from] !== undefined) {
    layout[to] = layout[from]!;
    delete layout[from];
  }
  return withLayout({ ...m, states, transitions, initials }, layout);
}

/** Makes `name` the initial state (the one Entry points at). */
export function setInitial(m: MachineNode, name: string): MachineNode {
  if (!m.states.some((s) => s.name === name) || (m.initials.length === 1 && m.initials[0]!.name === name)) return m;
  return { ...m, initials: [{ name, span: ZERO_SPAN, comments: m.initials[0]?.comments ?? [] }] };
}

/** Replaces the timelines a state plays. */
export function setPlays(m: MachineNode, state: string, timelines: readonly string[]): MachineNode {
  const s = m.states.find((x) => x.name === state);
  if (s === undefined || (s.plays.length === timelines.length && s.plays.every((p, i) => p.name === timelines[i]))) return m;
  const plays = timelines.map((name) => ({ name, span: ZERO_SPAN }));
  return { ...m, states: m.states.map((x) => (x === s ? { ...x, plays } : x)) };
}

/** The trigger a new transition starts with: a condition that is false, so drawing an edge never changes how the machine runs until it is edited. */
export function defaultTrigger(): TransitionTrigger {
  return { kind: "when", expr: { kind: "bool", value: false, span: ZERO_SPAN } };
}

/**
 * Adds a transition from a state (or {@link ANY_STATE}) to a state. It goes after the last transition that leaves the same node, so
 * the file stays grouped and the new edge is the last one tried. Returns the machine and the new transition's index, or the same
 * machine and `-1` when an end is not a state.
 *
 * @example
 * const { machine, index } = addTransition(m, "idle", "low", { kind: "afterEnd" });
 */
export function addTransition(m: MachineNode, from: string, to: string, trigger: TransitionTrigger = defaultTrigger()): { machine: MachineNode; index: number } {
  const fromOk = from === ANY_STATE || m.states.some((s) => s.name === from);
  if (!fromOk || !m.states.some((s) => s.name === to)) return { machine: m, index: -1 };
  const t: TransitionNode = { kind: "transition", from, to, trigger, span: ZERO_SPAN, toSpan: ZERO_SPAN, comments: [] };
  let at = m.transitions.length;
  for (let i = m.transitions.length - 1; i >= 0; i--) {
    if (m.transitions[i]!.from === from) {
      at = i + 1;
      break;
    }
  }
  const transitions = m.transitions.slice();
  transitions.splice(at, 0, t);
  return { machine: { ...m, transitions }, index: at };
}

/** Changes the ends or the trigger of transition `index`. */
export function updateTransition(m: MachineNode, index: number, patch: { from?: string; to?: string; trigger?: TransitionTrigger }): MachineNode {
  const t = m.transitions[index];
  if (t === undefined) return m;
  const from = patch.from ?? t.from;
  const to = patch.to ?? t.to;
  if ((from !== ANY_STATE && !m.states.some((s) => s.name === from)) || !m.states.some((s) => s.name === to)) return m;
  const next: TransitionNode = { ...t, from, to, trigger: patch.trigger ?? t.trigger };
  if (next.from === t.from && next.to === t.to && next.trigger === t.trigger) return m;
  const transitions = m.transitions.slice();
  transitions[index] = next;
  return { ...m, transitions };
}

/** Removes transition `index`. */
export function removeTransition(m: MachineNode, index: number): MachineNode {
  if (m.transitions[index] === undefined) return m;
  const transitions = m.transitions.slice();
  transitions.splice(index, 1);
  return { ...m, transitions };
}

/**
 * Moves transition `index` one place earlier (`dir` -1) or later (1) among the transitions that leave the same node, which changes
 * which one wins when several are true. Returns the machine and the transition's new index.
 */
export function moveTransition(m: MachineNode, index: number, dir: 1 | -1): { machine: MachineNode; index: number } {
  const t = m.transitions[index];
  if (t === undefined) return { machine: m, index };
  let other = -1;
  for (let i = index + dir; i >= 0 && i < m.transitions.length; i += dir) {
    if (m.transitions[i]!.from === t.from) {
      other = i;
      break;
    }
  }
  if (other < 0) return { machine: m, index };
  const transitions = m.transitions.slice();
  transitions[index] = transitions[other]!;
  transitions[other] = t;
  return { machine: { ...m, transitions }, index: other };
}

/** Moves one node of the graph to a (snapped) position. */
export function moveNode(m: MachineNode, id: string, to: Pt): MachineNode {
  const layout = completeLayout(m);
  const at = snapPoint(to);
  if (layout[id] !== undefined && layout[id]!.x === at.x && layout[id]!.y === at.y && parseLayout(m)[id] !== undefined) return m;
  return withLayout(m, { ...layout, [id]: at });
}

/** The trigger of a transition as a short phrase for lists and labels: `when Player.hp < 25`, `on Player.isHurt`, `after end`, `after 500 ms`. */
export function triggerText(t: TransitionTrigger, expr: (e: Extract<TransitionTrigger, { kind: "when" }>["expr"]) => string): string {
  switch (t.kind) {
    case "when":
      return `when ${expr(t.expr)}`;
    case "on":
      return `on ${t.path.segments.join(".")}`;
    case "afterEnd":
      return "after end";
    case "afterMs":
      return `after ${t.ms} ms`;
  }
}
