import type { Node } from "../types";
import { build } from "../lang/build";
import { lex } from "../lang/lex";
import { pushUndo } from "./history";
import type { EditorState, Found, Step } from "./model";
import { clone, commitIds, draft, failStep, find, idsOf, logInfo, okStep, reid } from "./model";
import { dropScreen } from "./screens";
import { targets } from "./select";

/**
 * Adds `add` classes and removes `rm` classes on a node. An `rm` entry with a trailing `*` removes every class with that prefix.
 * Mutates the node, so call it on a working copy.
 */
export function applyDiff(n: Node, add: readonly string[], rm: readonly string[]): Node {
  n.t = n.t.filter((t) => !rm.includes(t) && !rm.some((r) => r.endsWith("*") && t.startsWith(r.slice(0, -1))));
  for (const t of add) if (!n.t.includes(t)) n.t.push(t);
  return n;
}

/** Builds nodes from a tree expression with the working state's ids and user kits. */
export function buildIn(s: EditorState, src: string | readonly string[]): Node[] {
  const ids = idsOf(s);
  const made = build(src, { ids, kits: s.doc.user.kits });
  commitIds(s, ids);
  return made;
}

/** Places `nodes` inside, after or before the node `id`. Returns the nodes actually placed (none at a screen root for after and before). */
export function placeIn(s: EditorState, id: string, where: "inside" | "after" | "before", nodes: Node[]): Node[] {
  const f = find(s.doc, id);
  if (!f) return [];
  if (where === "inside") f.node.k.push(...nodes);
  else if (f.parent) f.parent.k.splice(f.index + (where === "before" ? 0 : 1), 0, ...nodes);
  else return [];
  return nodes;
}

/** Builds `src` and inserts it inside, after or before the selected element. The last new element becomes the selection. */
export function insert(state: EditorState, where: "inside" | "after" | "before", src: string): Step {
  const sel = find(state.doc, state.sel) ?? find(state.doc, state.doc.screens[0]?.root.id ?? null);
  if (!sel) return failStep(state, "select something first");
  const s = draft(state);
  pushUndo(s);
  const made = placeIn(s, sel.node.id, where, buildIn(s, src));
  const last = made[made.length - 1];
  if (last) {
    s.sel = last.id;
    s.multi = [];
  }
  return okStep(s);
}

/** Wraps the selected element in a new box. With no classes the box is `col gap-3`. */
export function wrap(state: EditorState, classes: string): Step {
  const f = find(state.doc, state.sel);
  if (!f || !f.parent) return { state, logs: [], effects: [], ok: false };
  const s = draft(state);
  pushUndo(s);
  const g = find(s.doc, s.sel) as Found;
  const ids = idsOf(s);
  const box: Node = { id: ids.next(), t: classes ? lex(classes) : ["col", "gap-3"], k: [g.node] };
  commitIds(s, ids);
  (g.parent as Node).k.splice(g.index, 1, box);
  s.sel = box.id;
  return okStep(s);
}

/** Duplicates each target (never a screen root) `n` times, right after the original. */
export function dupN(state: EditorState, n: number): Step {
  if (!targets(state).some((f) => f.parent)) return okStep(state);
  const s = draft(state);
  pushUndo(s);
  const ids = idsOf(s);
  let last: Node | undefined;
  for (const f of targets(s).filter((x) => x.parent)) {
    const p = f.parent as Node;
    for (let r = 0; r < n; r++) {
      const c = reid(clone(f.node), ids);
      p.k.splice(p.k.indexOf(f.node) + 1, 0, c);
      last = c;
    }
  }
  commitIds(s, ids);
  if (!s.multi.length && last) s.sel = last.id;
  return okStep(s);
}

/**
 * Deletes the targets and yanks them. With one selected element and `n` above 1, it deletes `n` siblings from there.
 * On a screen root it deletes the screen instead (the last one too).
 */
export function delN(state: EditorState, n: number): Step {
  const T0 = targets(state).filter((f) => f.parent);
  if (!T0.length) {
    const f = find(state.doc, state.sel);
    return f && !f.parent ? dropScreen(state, f.screen.id) : okStep(state);
  }
  const s = draft(state);
  pushUndo(s);
  const T = targets(s).filter((f) => f.parent);
  const f0 = T[0] as Found;
  const p0 = f0.parent as Node;
  if (!s.multi.length && n > 1) {
    const gone = p0.k.splice(f0.index, n);
    s.yank = gone.map(clone);
  } else {
    s.yank = T.map((f) => clone(f.node));
    for (const f of T) {
      const p = f.parent as Node;
      const j = p.k.indexOf(f.node);
      if (j >= 0) p.k.splice(j, 1);
    }
    s.multi = [];
  }
  s.sel = (p0.k[f0.index] ?? p0.k[f0.index - 1] ?? p0).id;
  s.last = { k: "del" };
  return okStep(s);
}

/** Copies the targets. With one selected element and `n` above 1, it copies `n` siblings from there. */
export function yank(state: EditorState, n: number): Step {
  const T = targets(state);
  const first = T[0];
  if (!first) return okStep(state);
  const s = draft(state);
  const picked =
    !state.multi.length && n > 1 && first.parent
      ? first.parent.k.slice(first.index, first.index + n).map(clone)
      : T.map((f) => clone(f.node));
  s.yank = picked;
  return okStep(s, [logInfo(`copied ${picked.length} element${picked.length > 1 ? "s" : ""}`)]);
}

/** Pastes the yank after the selection, or inside it. After a screen root pastes inside. Every pasted node gets a new id. */
export function paste(state: EditorState, where: "after" | "inside"): Step {
  if (!state.yank) return okStep(state);
  const f = find(state.doc, state.sel);
  if (!f) return okStep(state);
  const s = draft(state);
  pushUndo(s);
  const g = find(s.doc, s.sel) as Found;
  const ids = idsOf(s);
  const nodes = (state.yank as Node[]).map((x) => reid(clone(x), ids));
  commitIds(s, ids);
  if (where === "after" && !g.parent) where = "inside";
  if (where === "inside") g.node.k.push(...nodes);
  else (g.parent as Node).k.splice(g.index + 1, 0, ...nodes);
  const last = nodes[nodes.length - 1];
  if (last) s.sel = last.id;
  s.multi = [];
  return okStep(s);
}

/** Removes the last class `n` times from each target. */
export function dropLast(state: EditorState, n: number): Step {
  if (!targets(state).length) return okStep(state);
  const s = draft(state);
  pushUndo(s);
  for (const f of targets(s)) for (let r = 0; r < n; r++) f.node.t.pop();
  s.last = { k: "x" };
  return okStep(s);
}

/** Repeats the last change `n` times (`.`). With a count, a class change or drop-last runs on `n` siblings from the selection. */
export function repeat(state: EditorState, n: number): Step {
  const L = state.last;
  if (!L) return failStep(state, "nothing to repeat yet");
  if (L.k === "del") return delN(state, n);
  const T0 = targets(state);
  const first = T0[0];
  if (!first) return okStep(state);
  const s = draft(state);
  pushUndo(s);
  let T = targets(s);
  const t0 = T[0] as Found;
  if (!s.multi.length && n > 1 && t0.parent && (L.k === "diff" || L.k === "x")) {
    T = t0.parent.k
      .slice(t0.index, t0.index + n)
      .map((x) => find(s.doc, x.id))
      .filter((f): f is Found => f !== null);
  }
  if (L.k === "diff") T.forEach((f) => applyDiff(f.node, L.add, L.rm));
  else if (L.k === "x") T.forEach((f) => f.node.t.pop());
  else {
    let last: Node | undefined;
    for (const f of T) {
      for (let r = 0; r < n; r++) {
        const made = buildIn(s, L.src);
        if (L.k === "child") f.node.k.push(...made);
        else if (f.parent) f.parent.k.splice(f.parent.k.indexOf(f.node) + (L.k === "before" ? 0 : 1), 0, ...made);
        last = made[made.length - 1];
      }
    }
    if (last && !s.multi.length) s.sel = last.id;
  }
  return okStep(s);
}

/** One step of `h j k l` or a move (`Alt-j/k`, `J`/`K`). Mutates the working state. */
function navIn(s: EditorState, dir: "left" | "right" | "up" | "down", move: boolean): void {
  const f = find(s.doc, s.sel);
  if (!f) {
    const root = s.doc.screens[0]?.root;
    if (root) s.sel = root.id;
    return;
  }
  if (move) {
    if (!f.parent) return;
    const j = f.index + (dir === "up" ? -1 : 1);
    if (j < 0 || j >= f.parent.k.length) return;
    pushUndo(s);
    f.parent.k.splice(f.index, 1);
    f.parent.k.splice(j, 0, f.node);
    return;
  }
  let id: string | null | undefined = null;
  if (dir === "left") id = f.parent?.id;
  else if (dir === "right") id = f.node.k[0]?.id;
  else if (f.parent) id = f.parent.k[f.index + (dir === "up" ? -1 : 1)]?.id;
  else {
    const si = s.doc.screens.indexOf(f.screen) + (dir === "up" ? -1 : 1);
    id = s.doc.screens[si]?.root.id;
  }
  if (id) {
    s.sel = id;
    s.state = "idle";
  }
}

/**
 * Moves the selection: left to the parent, right to the first child, up and down between siblings
 * (between screens at a root). With `move`, up and down reorder the element instead. Repeats `n` times.
 */
export function nav(state: EditorState, dir: "left" | "right" | "up" | "down", move = false, n = 1): Step {
  const s = draft(state);
  for (let i = 0; i < n; i++) navIn(s, dir, move);
  return okStep(s);
}

const hasNode = (n: Node, id: string): boolean => n.id === id || n.k.some((c) => hasNode(c, id));

/**
 * Moves the element `id` with its subtree before or after `targetId`, or to the end of its children (`inside`).
 * Fails for a missing id, a screen root, a target inside the moved subtree, or a screen root target with before/after.
 * The move may cross screens. It pushes one undo entry and selects the moved element. A move that changes nothing is `ok` with no undo entry.
 */
export function moveNode(state: EditorState, id: string, targetId: string, where: "before" | "after" | "inside"): Step {
  const f = find(state.doc, id);
  const t = find(state.doc, targetId);
  if (!f || !t) return failStep(state, "no such element");
  if (!f.parent) return failStep(state, "a screen root can't be moved");
  if (hasNode(f.node, targetId)) return failStep(state, "can't move an element into itself");
  if (where !== "inside" && !t.parent) return failStep(state, "can't place beside a screen root");
  const dest = where === "inside" ? t.node : (t.parent as Node);
  const at = where === "inside" ? t.node.k.length : t.index + (where === "before" ? 0 : 1);
  if (dest === f.parent && (at === f.index || at === f.index + 1)) return okStep(state);
  const s = draft(state);
  pushUndo(s);
  const g = find(s.doc, id) as Found;
  (g.parent as Node).k.splice(g.index, 1);
  placeIn(s, targetId, where, [g.node]);
  s.sel = id;
  s.multi = [];
  return okStep(s);
}
/** Moves the selection to the next (`d` = 1) or previous (`d` = -1) element of the multi-selection. */
export function cycle(state: EditorState, d: number): Step {
  if (!state.multi.length) return okStep(state);
  const s = draft(state);
  const ids = s.multi;
  const i = s.sel ? ids.indexOf(s.sel) : -1;
  s.sel = ids[(i + d + ids.length) % ids.length] ?? s.sel;
  return okStep(s, [], [{ kind: "center" }]);
}

/** Selects an element, clearing the multi-selection and the preview state. */
export function select(state: EditorState, id: string): Step {
  if (!find(state.doc, id)) return failStep(state, "no such element");
  const s = draft(state);
  s.sel = id;
  s.multi = [];
  s.state = "idle";
  return okStep(s);
}
