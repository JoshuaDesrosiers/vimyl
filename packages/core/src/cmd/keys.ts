import { redo, undo } from "../doc/history";
import type { Effect, EditorState, Log, Step } from "../doc/model";
import { logErr, logInfo, logOk } from "../doc/model";
import { cycle, delN, dropLast, dupN, nav, paste, repeat, yank } from "../doc/tree";
import { commitBar } from "./bar";
import { runCmd } from "./commands";

/** A key press, as the studio reports it. */
export interface KeyEvent {
  key: string;
  ctrl?: boolean | undefined;
  shift?: boolean | undefined;
  alt?: boolean | undefined;
}

/** Deepest nesting of macros that play macros. */
const MAX_REPLAY = 3;

interface Acc {
  state: EditorState;
  logs: Log[];
  effects: Effect[];
}

const take = (acc: Acc, r: Step): void => {
  acc.state = r.state;
  acc.logs.push(...r.logs);
  acc.effects.push(...r.effects);
};

/** A copy with its own vim record, for key-machine bookkeeping that doesn't touch the document. */
function vimCopy(s: EditorState): EditorState {
  return {
    ...s,
    vim: {
      ...s.vim,
      macros: { ...s.vim.macros },
      rec: s.vim.rec ? { reg: s.vim.rec.reg, steps: [...s.vim.rec.steps] } : null,
    },
  };
}

/** Replays macro `reg`: its keys go back through `normalKey`, its bar commits through `commitBar`. */
function replay(acc: Acc, reg: string, depth: number): void {
  const steps = acc.state.vim.macros[reg];
  if (!steps) {
    acc.logs.push(logErr(`@${reg} is empty`));
    return;
  }
  if (depth >= MAX_REPLAY) return;
  acc.state = vimCopy(acc.state);
  acc.state.vim.lastReg = reg;
  for (const st of steps) {
    if ("key" in st) {
      const before = acc.effects.length;
      keyIn(acc, { key: st.key, ctrl: st.ctrl, shift: st.shift, alt: st.alt }, depth + 1);
      // The recorded bar commits that follow reopen nothing, so openBar effects from replayed keys are dropped.
      acc.effects = acc.effects.filter((ef, i) => i < before || ef.kind !== "openBar");
    } else if ("commit" in st) {
      const { mode, text, next } = st.commit;
      const r = commitBar(acc.state, mode, text, { next, replaying: true });
      take(acc, r);
    }
  }
  acc.logs.push(logOk(`played @${reg}`));
}

/** One key. Returns whether the key was used. `depth` counts macro nesting; above 0 the key isn't recorded. */
function keyIn(acc: Acc, e: KeyEvent, depth: number): boolean {
  const k = e.key;
  const ctrl = !!e.ctrl;
  const replaying = depth > 0;
  if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(k)) return false;
  const open = (mode: "edit" | "child" | "sib" | "before" | "cmd", seed?: string, clear?: boolean): void => {
    const ef: Effect = { kind: "openBar", mode };
    if (seed !== undefined) ef.seed = seed;
    if (clear) ef.clear = true;
    acc.effects.push(ef);
  };
  const sub = (cmd: string): void => take(acc, runCmd(acc.state, cmd));

  let s = vimCopy(acc.state);
  if (s.vim.rec && !replaying && !(k === "q" && !s.vim.pending)) {
    s.vim.rec.steps.push({ key: k, ctrl, shift: !!e.shift, alt: !!e.alt });
  }
  const p = s.vim.pending;
  s.vim.pending = "";
  const setState = (): void => {
    acc.state = s;
  };

  if (p === "q") {
    if (/^[a-z]$/.test(k)) {
      s.vim.rec = { reg: k, steps: [] };
      acc.logs.push(logInfo(`recording @${k} · press q to stop`));
    }
    setState();
    return true;
  }
  if (p === "@") {
    s.vim.count = "";
    setState();
    replay(acc, k === "@" ? s.vim.lastReg : k, depth);
    return true;
  }
  if (/^[1-9]$/.test(k) || (k === "0" && s.vim.count)) {
    s.vim.count += k;
    setState();
    return true;
  }
  const rawCount = s.vim.count;
  const n = Math.max(1, parseInt(rawCount || "1", 10));
  s.vim.count = "";
  setState();

  if (p === "d") {
    if (k === "d") take(acc, delN(acc.state, n));
    return true;
  }
  if (p === "y") {
    if (k === "y") take(acc, yank(acc.state, n));
    return true;
  }
  if (p === "c") {
    if (k === "c") open("edit", undefined, true);
    return true;
  }
  if (p === "g") {
    if (k === "g") {
      const root = acc.state.doc.screens[0]?.root.id ?? null;
      s = vimCopy(acc.state);
      s.sel = root;
      s.multi = [];
      setState();
      acc.effects.push({ kind: "center" });
    } else if (k === "r") sub("run");
    else if (k === "m") open("cmd", "mk ");
    else if (k === "K") open("cmd", "kit ");
    else if (k === "d") sub("draw");
    return true;
  }
  if (p === "z") {
    if (k === "z") acc.effects.push({ kind: "center" });
    else if (k === "f") acc.effects.push({ kind: "fit" });
    return true;
  }
  if (ctrl) {
    const kk = k.toLowerCase();
    if (kk === "r") take(acc, redo(acc.state));
    else if (kk === "z") take(acc, e.shift ? redo(acc.state) : undo(acc.state));
    else if (kk === "d") take(acc, dupN(acc.state, n));
    else return false;
    return true;
  }
  const move = !!e.alt;
  switch (k) {
    case "h":
    case "ArrowLeft":
      take(acc, nav(acc.state, "left", false, n));
      return true;
    case "l":
    case "ArrowRight":
      take(acc, nav(acc.state, "right", false, n));
      return true;
    case "j":
    case "ArrowDown":
      take(acc, nav(acc.state, "down", move, n));
      return true;
    case "k":
    case "ArrowUp":
      take(acc, nav(acc.state, "up", move, n));
      return true;
    case "J":
      take(acc, nav(acc.state, "down", true));
      return true;
    case "K":
      take(acc, nav(acc.state, "up", true));
      return true;
    case "i":
    case "a":
    case "Enter":
      open("edit");
      return true;
    case "I":
      open("child");
      return true;
    case "Tab":
      open(e.shift ? "sib" : "child");
      return true;
    case "o":
      open("sib");
      return true;
    case "O":
      open("before");
      return true;
    case "x":
      take(acc, dropLast(acc.state, n));
      return true;
    case "p":
      take(acc, paste(acc.state, "after"));
      return true;
    case "P":
      take(acc, paste(acc.state, "inside"));
      return true;
    case "u":
      take(acc, undo(acc.state));
      return true;
    case ".":
      take(acc, repeat(acc.state, n));
      return true;
    case "/":
      open("cmd", "/");
      return true;
    case ":":
      open("cmd", ":");
      return true;
    case "q": {
      s = vimCopy(acc.state);
      const rec = s.vim.rec;
      if (rec) {
        s.vim.macros[rec.reg] = rec.steps;
        s.vim.lastReg = rec.reg;
        s.vim.rec = null;
        acc.logs.push(logOk(`saved @${rec.reg} · ${rec.steps.length} steps`));
      } else s.vim.pending = "q";
      setState();
      return true;
    }
    case "@":
    case "d":
    case "y":
    case "c":
    case "g":
    case "z":
      s = vimCopy(acc.state);
      s.vim.pending = k;
      // Unlike the reference, a count typed before a prefix survives it, so `3dd` and `2yy` work.
      if (k !== "@") s.vim.count = rawCount;
      setState();
      return true;
    case "n":
      take(acc, cycle(acc.state, 1));
      return true;
    case "N":
      take(acc, cycle(acc.state, -1));
      return true;
    case "Escape":
      if (acc.state.multi.length) {
        s = vimCopy(acc.state);
        s.multi = [];
        setState();
      } else if (acc.state.state !== "idle") {
        s = vimCopy(acc.state);
        s.state = "idle";
        setState();
      }
      return true;
    case "\\":
      s = vimCopy(acc.state);
      s.doc = { ...s.doc, lofi: !s.doc.lofi };
      setState();
      return true;
    case "Delete":
    case "Backspace":
      take(acc, delN(acc.state, n));
      return true;
    case "?":
      acc.effects.push({ kind: "focusCheat" });
      return true;
    default:
      return false;
  }
}

/**
 * One normal-mode key: counts (`3dd`), prefixes `d y c g z q @`, macros (`qa…q`, `@a`, `@@`), movement, editing and repeat.
 * Keys that need the studio return effects (`openBar`, `center`, `fit`, `run`, `draw`, `focusCheat`).
 * `ok` is false when the key was not used (the studio can then let the browser handle it).
 */
export function normalKey(state: EditorState, e: KeyEvent): Step {
  const acc: Acc = { state, logs: [], effects: [] };
  const handled = keyIn(acc, e, 0);
  return { state: handled ? acc.state : state, logs: acc.logs, effects: acc.effects, ok: handled };
}
