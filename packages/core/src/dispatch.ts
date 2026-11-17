/**
 * Dense per-hook dispatch lists.
 *
 * `fixedUpdate`, `update` and `lateUpdate` each have one array holding only the components
 * whose class overrides that hook (the class bitmask decides at registration). A component
 * stays in its lists while disabled; the phase loops skip it with one flag test, so
 * enabling and disabling is O(1) and keeps execution order stable. Destroyed components are
 * dropped by an in-place compaction once enough of them pile up.
 *
 * Order inside a list is the components' registration order (`__order`). Registration
 * normally appends. Hot reload re-registers with the old order and is inserted in place.
 */
import type { Component } from "./component";
import { HOOK } from "./component";

/** Index of each list in {@link Dispatcher.lists}. */
export const LIST = { fixed: 0, update: 1, late: 2 } as const;

const MASKS = [HOOK.fixedUpdate, HOOK.update, HOOK.lateUpdate] as const;

/**
 * The dispatch lists of one scene.
 *
 * @example
 * dispatcher.add(component);
 * for (const c of dispatcher.lists[LIST.update]) if (c.__run) c.update!(dt);
 */
export class Dispatcher {
  readonly lists: Component[][] = [[], [], []];
  private deadEntries = 0;

  /** Registers a component in the lists of every hot hook it implements. */
  add(c: Component): void {
    const mask = c.__info.mask;
    for (let k = 0; k < 3; k++) {
      if ((mask & MASKS[k]!) === 0) continue;
      const list = this.lists[k]!;
      const last = list[list.length - 1];
      if (last === undefined || last.__order <= c.__order) {
        list.push(c);
      } else {
        let lo = 0;
        let hi = list.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (list[mid]!.__order <= c.__order) lo = mid + 1;
          else hi = mid;
        }
        list.splice(lo, 0, c);
      }
    }
  }

  /** Removes a component from all lists right away. Cold path (hot reload, tests). */
  remove(c: Component): void {
    for (let k = 0; k < 3; k++) {
      const list = this.lists[k]!;
      const at = list.indexOf(c);
      if (at >= 0) list.splice(at, 1);
    }
  }

  /** Marks a component as gone for good. Its entries are dropped on a later `compact`. */
  retire(c: Component): void {
    if (c.__dead) return;
    c.__dead = true;
    const mask = c.__info.mask;
    for (let k = 0; k < 3; k++) if ((mask & MASKS[k]!) !== 0) this.deadEntries++;
  }

  /** Compacts when retired entries are a sizable share of the lists. Call only outside the phase loops. */
  maybeCompact(): void {
    if (this.deadEntries === 0) return;
    const total = this.lists[0]!.length + this.lists[1]!.length + this.lists[2]!.length;
    if (this.deadEntries >= 32 || this.deadEntries * 4 >= total) this.compact();
  }

  /** Drops every retired component from the lists, in place and in order. */
  compact(): void {
    for (let k = 0; k < 3; k++) {
      const list = this.lists[k]!;
      let w = 0;
      for (let r = 0; r < list.length; r++) {
        const c = list[r]!;
        if (!c.__dead) list[w++] = c;
      }
      while (list.length > w) list.pop();
    }
    this.deadEntries = 0;
  }

  /**
   * The components that would run a hook now, in order. Allocates; for tests and tools.
   *
   * @example
   * dispatcher.runnable(LIST.update).map((c) => c.__info.name);
   */
  runnable(list: number): Component[] {
    return this.lists[list]!.filter((c) => c.__run && !c.__dead);
  }
}
