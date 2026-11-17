/**
 * Data bindings with dirty tracking.
 *
 * A binding connects a compiled expression to one node property (`text` of a text node,
 * `value` of a progress node). It stores the version of every view model property it read
 * the last time. A frame recomputes a binding only when one of those versions moved, or
 * when it was invalidated (a timeline stopped writing its target).
 */
import type { SceneNode } from "./node";
import type { Evaluator, PathDep } from "./expr";
import type { PropAccessor } from "./props";

/** One live binding. */
export interface Binding {
  readonly node: SceneNode;
  readonly prop: PropAccessor;
  readonly evaluate: Evaluator;
  readonly deps: readonly PathDep[];
  /** Versions of `deps` at the last evaluation. */
  readonly seen: Uint32Array;
  /** True until the first evaluation, and after `invalidate`. */
  dirty: boolean;
}

/**
 * Creates a binding. It evaluates on the first `updateBindings` call.
 *
 * @example
 * const b = createBinding(textNode, propAccessor("text")!, evaluator, deps);
 */
export function createBinding(node: SceneNode, prop: PropAccessor, evaluate: Evaluator, deps: readonly PathDep[]): Binding {
  return { node, prop, evaluate, deps, seen: new Uint32Array(deps.length), dirty: true };
}

/**
 * Re-evaluates every binding whose sources changed. Returns how many were recomputed.
 * Allocation free apart from the strings text templates build.
 *
 * @example
 * updateBindings(scene.bindings);
 */
export function updateBindings(list: readonly Binding[]): number {
  let recomputed = 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    let dirty = b.dirty;
    if (!dirty) {
      const deps = b.deps;
      for (let k = 0; k < deps.length; k++) {
        const d = deps[k]!;
        if (d.vm.versions[d.index] !== b.seen[k]) {
          dirty = true;
          break;
        }
      }
    }
    if (!dirty) continue;
    for (let k = 0; k < b.deps.length; k++) {
      const d = b.deps[k]!;
      b.seen[k] = d.vm.versions[d.index]!;
    }
    b.dirty = false;
    b.prop.set(b.node, b.evaluate());
    recomputed++;
  }
  return recomputed;
}

/**
 * Marks every binding that targets `node.prop` dirty, so it writes again on the next update.
 * Called when a timeline stops animating a property and the bound value must take over.
 *
 * @example
 * invalidateBindings(list, messageNode, "text");
 */
export function invalidateBindings(list: readonly Binding[], node: SceneNode, prop: string): void {
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.node === node && b.prop.name === prop) b.dirty = true;
  }
}
