/**
 * The selection: nodes of the scene being edited, or a prefab. Shared by the hierarchy, the inspector and the stage.
 */
import { computed, signal, type ReadonlySignal } from "@preact/signals-react";

/** One selected thing. */
export type SelItem = { kind: "node"; owner: string; id: string } | { kind: "prefab"; name: string };

/** A stable string key for a selected thing. */
export function selKey(item: SelItem): string {
  return item.kind === "node" ? `n:${item.owner}/${item.id}` : `p:${item.name}`;
}

/**
 * The selection model. Signals are the only state; `keys` is the set the rows read.
 *
 * @example
 * const sel = new Selection();
 * sel.set([{ kind: "node", owner: "Hud", id: "ghost" }]);
 * sel.primary.value; // the last item
 */
export class Selection {
  /** Selected items in selection order; the last is the primary one (the inspector's header). */
  readonly items = signal<readonly SelItem[]>([]);
  /** The row a Shift-click range extends from. */
  readonly anchor = signal<SelItem | null>(null);
  readonly keys: ReadonlySignal<ReadonlySet<string>> = computed(() => new Set(this.items.value.map(selKey)));
  readonly primary: ReadonlySignal<SelItem | null> = computed(() => this.items.value[this.items.value.length - 1] ?? null);

  /** Replaces the selection. */
  set(items: readonly SelItem[], anchor: SelItem | null = items[items.length - 1] ?? null): void {
    const seen = new Set<string>();
    const unique = items.filter((i) => {
      const k = selKey(i);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    this.items.value = unique;
    this.anchor.value = anchor;
  }

  clear(): void {
    this.set([], null);
  }

  /** Adds or removes `item` (Ctrl-click). */
  toggle(item: SelItem): void {
    const k = selKey(item);
    if (this.keys.value.has(k)) this.set(this.items.value.filter((i) => selKey(i) !== k), item);
    else this.set([...this.items.value, item], item);
  }

  /**
   * Selects the rows between the anchor and `to` (Shift-click, Shift+arrow). `order` is the visible rows in display order.
   * Without an anchor it selects just `to`.
   */
  extendTo(order: readonly SelItem[], to: SelItem): void {
    const a = this.anchor.value;
    const from = a === null ? -1 : order.findIndex((i) => selKey(i) === selKey(a));
    const end = order.findIndex((i) => selKey(i) === selKey(to));
    if (from < 0 || end < 0) {
      this.set([to], to);
      return;
    }
    const [lo, hi] = from <= end ? [from, end] : [end, from];
    const range = order.slice(lo, hi + 1);
    // Keep the anchor as the first item and the target as the last (primary).
    const ordered = from <= end ? range : range.slice().reverse();
    this.items.value = ordered;
  }

  has(item: SelItem): boolean {
    return this.keys.value.has(selKey(item));
  }

  /** Removes every item `keep` rejects (a node was deleted). */
  prune(keep: (item: SelItem) => boolean): void {
    const next = this.items.value.filter(keep);
    if (next.length !== this.items.value.length) this.set(next, next.includes(this.anchor.value as SelItem) ? this.anchor.value : (next[next.length - 1] ?? null));
  }
}
