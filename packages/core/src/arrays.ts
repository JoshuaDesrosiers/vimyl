/**
 * Removes the first occurrence of `item` from `arr` in place, keeping order. Unlike
 * `splice`, it does not allocate the array of removed items, so hot paths can use it.
 *
 * @example
 * removeItem(parent.children, node);
 */
export function removeItem<T>(arr: T[], item: T): boolean {
  const at = arr.indexOf(item);
  if (at < 0) return false;
  for (let k = at + 1; k < arr.length; k++) arr[k - 1] = arr[k]!;
  arr.pop(); // not length--: shrinking to 0 drops the backing store and the next push allocates a new one
  return true;
}
/**
 * Empties an array without giving up its backing store. `arr.length = 0` frees it, so the
 * next `push` allocates; popping keeps the capacity.
 *
 * @example
 * clearArray(out);
 */
export function clearArray<T>(arr: T[]): void {
  while (arr.length > 0) arr.pop();
}

/**
 * A FIFO queue that is emptied every frame without allocating. Slots are reused, so
 * the backing array only ever grows to the largest burst.
 *
 * @example
 * q.push(node);
 * for (let i = 0; i < q.count; i++) use(q.at(i));
 * q.clear();
 */
export class Queue<T> {
  private items: (T | null)[] = [];
  /** Number of queued items. */
  count = 0;

  push(item: T): void {
    if (this.count < this.items.length) this.items[this.count] = item;
    else this.items.push(item);
    this.count++;
  }

  /** The item at position `i` (0 to `count - 1`). */
  at(i: number): T {
    return this.items[i]!;
  }

  /** Forgets all items (and releases the references) but keeps the storage. */
  clear(): void {
    for (let i = 0; i < this.count; i++) this.items[i] = null;
    this.count = 0;
  }
}