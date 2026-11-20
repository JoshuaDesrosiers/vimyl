/** Makes a node id source. `next()` returns "e1", "e2", ...; `peek()` is the counter's current value. */
export function makeIds(start = 1): { next(): string; peek(): number } {
  let n = start - 1;
  return {
    next: () => "e" + ++n,
    peek: () => n,
  };
}
