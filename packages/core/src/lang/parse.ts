import { clamp } from "./num";

/** A parsed item: either a leaf with classes or a `( … )` group. Both carry a repeat count and children. */
export type Item =
  | { kind: "leaf"; t: string[]; n: number; kids: Item[] }
  | { kind: "group"; items: Item[]; n: number; kids: Item[] };

const OP = /^[>+^]$/;
const REPEAT = /^\*\d+$/;
const TAIL_REPEAT = /^(.+)\*(\d+)$/;
const GROUP_END = /^\)\*(\d+)$/;

/**
 * Parses tokens into items.
 * `>` makes the next item a child of the previous one, `+` adds a sibling,
 * `^` climbs one level (never above the top), `( … )*N` is a repeated group.
 */
export function parse(T: readonly string[]): Item[] {
  let i = 0;
  const at = (j: number): string => T[j] ?? "";

  function seq(): Item[] {
    const top: Item[] = [];
    const stack: Item[][] = [top];
    let last: Item | null = null;
    while (i < T.length && at(i)[0] !== ")") {
      const tok = at(i);
      if (OP.test(tok)) {
        i++;
        if (tok === ">" && last) {
          stack.push(last.kids);
          last = null;
        } else if (tok === "^" && stack.length > 1) {
          stack.pop();
          last = null;
        }
        continue;
      }
      let item: Item;
      if (tok === "(") {
        i++;
        item = { kind: "group", items: seq(), n: 1, kids: [] };
        if (i < T.length) {
          const m = at(i).match(GROUP_END);
          if (m) item.n = clamp(+(m[1] ?? 1), 1, 40);
          i++;
        }
      } else {
        const t: string[] = [];
        let n = 1;
        while (i < T.length && !/^[>+^(]$/.test(at(i)) && at(i)[0] !== ")") {
          let x = at(i++);
          if (REPEAT.test(x)) {
            n = +x.slice(1);
            continue;
          }
          if (x[0] !== '"') {
            const m = x.match(TAIL_REPEAT);
            if (m) {
              x = m[1] ?? x;
              n = +(m[2] ?? 1);
            }
          }
          t.push(x);
        }
        if (!t.length) continue;
        item = { kind: "leaf", t, n: clamp(n, 1, 40), kids: [] };
      }
      (stack[stack.length - 1] as Item[]).push(item);
      last = item;
    }
    return top;
  }

  const out: Item[] = [];
  while (i < T.length) {
    out.push(...seq());
    if (i < T.length) i++;
  }
  return out;
}
