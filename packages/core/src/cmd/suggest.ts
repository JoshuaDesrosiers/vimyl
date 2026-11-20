import type { Env } from "../types";
import { PATHS, VOCAB } from "../lang/tables";
import type { VocabGroup } from "../lang/tables";
import { catOf, valid } from "../lang/validate";
import type { BarMode, EditorState } from "../doc/model";
import { scopeCSS } from "../doc/user";
import { CMDS } from "./commands";

/** One suggestion. `full` marks a whole command that replaces the line. */
export interface Suggestion {
  k: string;
  d: string;
  full?: true;
}

/** The suggestions for the text at the cursor, and the span of text a pick replaces. */
export interface Suggestions {
  list: Suggestion[];
  start: number;
  end: number;
  pre: string;
}

/** A highlighted span of the bar text. `cls` is `k-<category>`, `k-bad`, `k-op`, `k-var` or `k-pat`; "" for white space. */
export interface Span {
  text: string;
  cls: string;
}

/** The bar's tokens: white space, data conditions, quoted text, groups, operators, and plain words (reference `PAINTRX`). */
const PAINTRX =
  /\s+|[^\s()>+^"|]*\*!?[A-Za-z_]\w*(?:(?:==|!=|>=|<=|>|<)[^\s()+^"|]+)?|[^\s()>+^"]*"[^"]*"?|\)(?:\*\d+)?|\(|[>+^|]|[^\s()>+^"|]+/g;

const CMDWORD = /^(sel|s|add|rm|set|toggle|inc|dec|data|run|go|lo|hi|dark|light|theme|play|wrap|dup|del|undo|redo|new|state|fit|w|e!|reg|help|q)$/;
/** Variant prefixes. The reference lists only some; the breakpoints and `tab` are included so `md:p-4` paints as a variant. */
const VARIANT = /^((?:(?:dark|light|lo|hi|mob|tab|desk|hov|prs|foc|on|sm|md|lg|xl|2xl):)+)(.*)$/;

/**
 * The suggestion list: `VOCAB`, with a "Yours" group first (your aliases, kits and CSS classes)
 * and a "Paths" group after "Canvas" (built-in and drawn strokes).
 */
export function vocabFor(s: Pick<EditorState, "doc">): VocabGroup[] {
  const { doc } = s;
  const groups: VocabGroup[] = VOCAB.map((g) => g);
  const yours: [string, string][] = [
    ...Object.entries(doc.user.pats).map(([k, v]): [string, string] => [k, "Yours: " + v]),
    ...Object.keys(doc.user.kits).map((k): [string, string] => ["@" + k, "Your kit"]),
    ...[...scopeCSS(doc.user.css).classes].map((c): [string, string] => [c, "From your CSS"]),
  ];
  const paths: [string, string][] = [
    ...Object.keys(PATHS).map((k): [string, string] => ["path-" + k, "Built-in stroke"]),
    ...Object.keys(doc.paths).map((k): [string, string] => ["path-" + k, "Your stroke"]),
    ["sw-4", "Stroke width 4px"],
    ["draw", "Draws itself in"],
    ["stroke-rose-500", "Stroke color (fg- works too)"],
    ["fill-amber-300", "Fill a closed path"],
    ['path-"M0 50 L100 50"', "Any SVG path"],
  ];
  const at = groups.findIndex((g) => g[0] === "Canvas");
  groups.splice(at + 1, 0, ["Paths", paths]);
  if (yours.length) groups.unshift(["Yours", yours]);
  return groups;
}

/** The word under the cursor, or null inside quotes (reference `tokenAt`). */
export function tokenAt(text: string, cursor: number): { start: number; end: number; pre: string } | null {
  if ((text.slice(0, cursor).match(/"/g) || []).length % 2) return null;
  const brk = /[\s()>+^|]/;
  let s = cursor;
  while (s > 0 && !brk.test(text[s - 1] as string)) s--;
  let e = cursor;
  while (e < text.length && !brk.test(text[e] as string)) e++;
  return { start: s, end: e, pre: text.slice(s, cursor) };
}

/** Completions for the bar (reference `suggest`): command lines in command mode, else classes. At most 8. */
export function suggest(o: { text: string; cursor: number; mode: BarMode; vocab: readonly VocabGroup[] }): Suggestions {
  const { text: v, cursor, mode, vocab } = o;
  if (mode === "cmd" && !/\|/.test(v) && !v.startsWith("/") && !/^:\s*(sel|s|add|rm)\s/.test(v)) {
    const q = v.trim();
    const list = CMDS.filter(([k]) => k.startsWith(q) && k.trim() !== q)
      .slice(0, 8)
      .map(([k, d]): Suggestion => ({ k, d, full: true }));
    return { list, start: 0, end: v.length, pre: q };
  }
  const t = tokenAt(v, cursor);
  const none: Suggestions = { list: [], start: t?.start ?? cursor, end: t?.end ?? cursor, pre: t?.pre ?? "" };
  if (!t || !t.pre || t.pre === ":" || t.pre === "/") return none;
  const raw = t.pre.replace(/^[/!]/, "");
  const lead = t.pre.slice(0, t.pre.length - raw.length);
  const vm = raw.match(new RegExp(VARIANT.source.replace("+)(", "*)("))) as RegExpMatchArray;
  const variant = vm[1] as string;
  const pfx = lead + variant;
  const q = vm[2] as string;
  const pool = vocab
    .flatMap(([g, items]) => items.map(([k, d]) => ({ k, d, g })))
    .filter((x) => !(variant && (x.k[0] === "@" || x.g === "States & variants" || x.g === "Interaction")));
  let a = pool.filter((x) => x.k.startsWith(q) && pfx + x.k !== t.pre);
  if (a.length < 8 && q.length > 1) {
    a = a.concat(pool.filter((x) => !x.k.startsWith(q) && (x.k.includes(q) || x.d.toLowerCase().includes(q.toLowerCase()))));
  }
  if (!q) a = [];
  const seen = new Set<string>();
  const list = a
    .filter((x) => !seen.has(x.k) && !!seen.add(x.k))
    .slice(0, 8)
    .map((x): Suggestion => ({ k: pfx + x.k, d: x.d }));
  return { list, start: t.start, end: t.end, pre: t.pre };
}

/**
 * The highlighted spans of the bar text (reference `paintBar`). Valid tokens get `k-<category>`, others `k-bad`.
 * Operators are `k-op`, the variant prefix is `k-var`, command words in command mode are `k-pat`.
 * The text of the spans joins back to the input.
 */
export function paint(text: string, mode: BarMode, e: Env): Span[] {
  const cmd = mode === "cmd";
  const out: Span[] = [];
  for (const t of text.match(PAINTRX) || []) {
    if (/^\s+$/.test(t)) out.push({ text: t, cls: "" });
    else if (t === "|") out.push({ text: t, cls: "k-op" });
    else if (cmd && (/^[:/]/.test(t) || CMDWORD.test(t))) out.push({ text: t, cls: "k-pat" });
    else if (/^[>+^(]$|^\)/.test(t) || /^\*\d+$/.test(t)) out.push({ text: t, cls: "k-op" });
    else {
      const bang = t[0] === "!" ? "!" : "";
      const raw = t.replace(/^!/, "");
      const ok = valid(raw, e) || (cmd && /^[A-Za-z_]\w*(=.*)?$/.test(raw));
      const cls = "k-" + (ok ? catOf(raw, e.userPats) : "bad");
      const m = raw.match(VARIANT);
      if (m) {
        if (bang) out.push({ text: bang, cls });
        out.push({ text: m[1] as string, cls: "k-var" });
        if (m[2]) out.push({ text: m[2], cls });
      } else out.push({ text: t, cls });
    }
  }
  return out;
}
