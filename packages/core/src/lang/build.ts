import type { Env, Node } from "../types";
import { KITS } from "./tables";
import { lex } from "./lex";
import { has } from "./num";
import { parse } from "./parse";
import type { Item } from "./parse";

/** Most nodes one `build` call creates. */
export const BUDGET = 400;
/** Deepest nesting `build` follows. */
export const MAX_DEPTH = 10;
/** Cap on loop iterations per build, so empty repeated groups cannot spin. */
const MAX_STEPS = 20000;

/** What `build` needs from the document: the id source and the user kits. */
export type BuildEnv = Pick<Env, "ids" | "kits">;

/**
 * Kit ASTs, keyed by kit expression. Parsing is pure, so this only saves work;
 * keying by the text means a redefined user kit is never served stale.
 * Items are never mutated after parsing.
 */
const KAST = new Map<string, Item[]>();
const KAST_MAX = 256;

function kitAst(expr: string): Item[] {
  let a = KAST.get(expr);
  if (!a) {
    if (KAST.size >= KAST_MAX) KAST.clear();
    a = parse(lex(expr));
    KAST.set(expr, a);
  }
  return a;
}

/** The expression for kit `name`, user kits first. */
function kitExpr(name: string, env: BuildEnv): string | undefined {
  if (has(env.kits, name)) return env.kits[name];
  if (has(KITS, name)) return KITS[name];
  return undefined;
}

/** Builds nodes from a tree expression (or pre-lexed tokens). Never throws; stops at 400 nodes. */
export function build(src: string | readonly string[], env: BuildEnv): Node[] {
  let budget = BUDGET;
  let steps = MAX_STEPS;

  function inst(items: readonly Item[], depth: number): Node[] {
    const out: Node[] = [];
    if (depth > MAX_DEPTH) return out;
    for (const it of items) {
      for (let r = 0; r < it.n; r++) {
        if (budget <= 0 || steps-- <= 0) break;
        let nodes: Node[];
        if (it.kind === "group") {
          nodes = inst(it.items, depth + 1);
        } else {
          const kit = it.t.find((x) => x[0] === "@" && kitExpr(x.slice(1), env) !== undefined);
          if (kit !== undefined) {
            nodes = inst(kitAst(kitExpr(kit.slice(1), env) as string), depth + 1);
            const extra = it.t.filter((x) => x !== kit);
            const root = nodes[0];
            if (root) root.t.push(...extra);
          } else {
            nodes = [{ id: env.ids.next(), t: it.t.slice(), k: [] }];
            budget--;
          }
        }
        const lastNode = nodes[nodes.length - 1];
        if (it.kids.length && lastNode) lastNode.k.push(...inst(it.kids, depth + 1));
        out.push(...nodes);
      }
    }
    return out;
  }

  return inst(parse(typeof src === "string" ? lex(src) : src), 0);
}
