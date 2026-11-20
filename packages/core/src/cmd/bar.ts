import type { Node } from "../types";
import { lex } from "../lang/lex";
import { pushUndo } from "../doc/history";
import type { BarMode, EditorState, Step } from "../doc/model";
import { clone, draft, failStep, find, logInfo, logOk, okStep } from "../doc/model";
import { matchSel } from "../doc/select";
import { applyDiff, buildIn } from "../doc/tree";
import { NO_SCREENS, runPipeline } from "./commands";

/** Splits tokens at the first top-level `>`: the target's own classes, and the children expression (or null). */
export function topSplit(T: readonly string[]): [string[], string[] | null] {
  let d = 0;
  for (let i = 0; i < T.length; i++) {
    const t = T[i] as string;
    if (t === "(") d++;
    else if (t[0] === ")") d--;
    else if (t === ">" && d === 0) return [T.slice(0, i), T.slice(i + 1)];
  }
  return [[...T], null];
}

/** Splits tokens into classes to add and classes to remove (`!cls`). Operators are dropped. */
export function splitDiff(T: readonly string[]): { add: string[]; rm: string[] } {
  const add: string[] = [];
  const rm: string[] = [];
  for (const t of T) {
    if (/^[>+^()]/.test(t)) continue;
    if (t[0] === "!" && t.length > 1) rm.push(t.slice(1));
    else add.push(t);
  }
  return { add, rm };
}

/** The selector in a command line that starts with `/q` or `:sel q`, for live match preview, else null. */
export function cmdSelQuery(v: string): string | null {
  const first = (v.split("|")[0] as string).trim();
  if (first.startsWith("/")) return first.slice(1);
  const m = first.match(/^:\s*(?:sel|s)\s+(.*)$/);
  return m ? (m[1] as string) : null;
}

/** Applies a typed line to the working state's selected element, with no history or logging. Returns the new elements. */
function applyBar(s: EditorState, mode: Exclude<BarMode, "cmd">, text: string): Node[] {
  const f = find(s.doc, s.sel);
  if (!f) return [];
  const T = lex(text);
  if (mode === "edit" && s.multi.length > 1) {
    const { add, rm } = splitDiff(T);
    for (const id of s.multi) {
      const x = find(s.doc, id);
      if (x) applyDiff(x.node, add, rm);
    }
    return [];
  }
  if (mode === "edit") {
    const [own, kids] = topSplit(T);
    f.node.t = own.filter((t) => !/^[+^()]/.test(t) && t[0] !== ")");
    if (kids && kids.length) {
      const made = buildIn(s, kids);
      f.node.k.push(...made);
      return made;
    }
    return [];
  }
  if (!T.length) return [];
  const made = buildIn(s, T);
  if (mode === "child") {
    f.node.k.push(...made);
    return made;
  }
  if (!f.parent) return [];
  f.parent.k.splice(f.index + (mode === "before" ? 0 : 1), 0, ...made);
  return made;
}

/** Makes sure something is selected before a non-command bar opens, as the reference does. */
function ensureSel(s: EditorState): void {
  if (!find(s.doc, s.sel)) {
    const root = s.doc.screens[0]?.root;
    if (root) s.sel = root.id;
  }
}

/**
 * The live preview while typing: the state with the line applied but no history, plus the new element ids.
 * In `cmd` mode, `match` holds the ids a `/q` or `:sel q` line would select.
 */
export function previewBar(
  state: EditorState,
  mode: BarMode,
  text: string,
): { state: EditorState; made: string[]; match: string[] } {
  if (mode === "cmd") {
    const q = cmdSelQuery(text);
    return { state, made: [], match: q ? matchSel(state.doc, q) : [] };
  }
  const s = draft(state);
  ensureSel(s);
  const made = applyBar(s, mode, text);
  return { state: s, made: made.map((n) => n.id), match: [] };
}

/**
 * Applies a typed line (Enter).
 * - `edit`: the text before the first top-level `>` replaces the classes; what follows is built as children.
 *   With several elements selected, only the class difference (`cls` added, `!cls` removed) is applied to each.
 * - `child`, `sib`, `before`: the text is built and inserted there; the last new element is selected.
 * - `cmd`: the text runs as a command pipeline.
 * `next` (Tab or Shift-Tab) asks the studio to open another bar on the result. While recording a macro the commit is
 * recorded, unless `replaying` is set.
 */
export function commitBar(
  state: EditorState,
  mode: BarMode,
  text: string,
  opts: { next?: "child" | "sib" | null; replaying?: boolean } = {},
): Step {
  const next = opts.next ?? null;
  const s = draft(state);
  if (s.vim.rec && !opts.replaying) s.vim.rec.steps.push({ commit: { mode, text, next } });

  if (mode === "cmd") {
    const v = text.trim();
    if (!v || v === ":" || v === "/") return okStep(s);
    const r = runPipeline(s, v);
    return { ...r, logs: [logInfo(v), ...r.logs] };
  }

  if (!s.doc.screens.length) return failStep(s, NO_SCREENS);
  ensureSel(s);
  const target = s.sel;
  const multi = mode === "edit" && s.multi.length > 1;
  const made = applyBar(s, mode, text);
  const logs = [];
  const changed = JSON.stringify(s.doc.screens) !== JSON.stringify(state.doc.screens);
  if (changed) {
    pushUndo(s, clone(state.doc.screens));
    if (multi) {
      s.last = { k: "diff", ...splitDiff(lex(text)) };
      logs.push(logOk(`changed ${s.multi.length} elements`));
    } else if (mode === "edit") {
      const old = find(state.doc, target);
      const cur = find(s.doc, target);
      if (old && cur) {
        const add = cur.node.t.filter((t) => !old.node.t.includes(t));
        const rm = old.node.t.filter((t) => !cur.node.t.includes(t));
        const kids = topSplit(lex(text))[1];
        s.last = made.length && kids ? { k: "child", src: kids.join(" ") } : { k: "diff", add, rm };
      }
    } else {
      s.last = { k: mode, src: text };
    }
  }
  const lastMade = made[made.length - 1];
  if (lastMade && (mode !== "edit" || next)) {
    s.sel = lastMade.id;
    s.multi = [];
  }
  return okStep(s, logs, next ? [{ kind: "openBar", mode: next }] : []);
}

/** Esc in the bar: nothing changes, but a macro in progress records the cancel. */
export function cancelBar(state: EditorState, replaying = false): Step {
  if (!state.vim.rec || replaying) return okStep(state);
  const s = draft(state);
  (s.vim.rec as NonNullable<EditorState["vim"]["rec"]>).steps.push({ cancel: true });
  return okStep(s);
}
