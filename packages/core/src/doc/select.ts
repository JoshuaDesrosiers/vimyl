import { screenBy } from "../data/run";
import { lex } from "../lang/lex";
import type { Doc, EditorState, Found } from "./model";
import { find, walk } from "./model";

/** The elements commands act on: the multi-selection, else the one selected element. */
export function targets(s: Pick<EditorState, "doc" | "sel" | "multi">): Found[] {
  if (s.multi.length) return s.multi.map((id) => find(s.doc, id)).filter((f): f is Found => f !== null);
  const f = find(s.doc, s.sel);
  return f ? [f] : [];
}

/**
 * Ids of the elements that carry every class in the query, in document order.
 * `in:Name` limits the search to one screen. `"text"` matches text content, ignoring case.
 * A trailing `*` matches by prefix.
 */
export function matchSel(doc: Pick<Doc, "screens">, query: string): string[] {
  const T = lex(query).filter((t) => t && !/^[>+^()]/.test(t));
  if (!T.length) return [];
  let scope: { id: string } | null = null;
  const want: string[] = [];
  for (const t of T) {
    const m = t.match(/^in:(.+)$/);
    if (m) scope = screenBy(doc, m[1] as string);
    else want.push(t);
  }
  const ids: string[] = [];
  walk(doc, (n, _p, _i, sc) => {
    if (scope && sc.id !== scope.id) return;
    if (!want.length && !scope) return;
    const hit = want.every((w) =>
      w[0] === '"'
        ? n.t.some((x) => x[0] === '"' && x.toLowerCase().includes(w.slice(1, -1).toLowerCase()))
        : w.endsWith("*")
          ? n.t.some((x) => x.startsWith(w.slice(0, -1)))
          : w[0] === "@"
            ? false
            : n.t.includes(w),
    );
    if (hit) ids.push(n.id);
  });
  return ids;
}
