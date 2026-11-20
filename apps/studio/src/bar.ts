import { previewBar, commitBar, cancelBar, find, lex, strip, suggest, paint, env, vocabFor, esc } from "@griddle/core";
import type { BarMode } from "@griddle/core";
import { $, app, cur, dispatch, log, render, onRender, onEffect, playIds } from "./store";

const bIn = $<HTMLInputElement>("#bIn");
const bHl = $("#bHl");
const pop = $("#pop");

export const barField = (): HTMLInputElement => bIn;

const MODEL: Record<string, string> = { edit: "INSERT", medit: "INSERT", child: "INSIDE", sib: "AFTER", before: "BEFORE", cmd: "COMMAND" };
const KEYS: Record<string, [string, string][]> = {
  idle: [["i", "edit classes"], ["Tab", "add inside"], ["o", "add after"], ["hjkl", "walk"], ["dd yy p", "cut copy paste"], [".", "repeat"], ["/", "select by class"], ["qa…q @a", "macro"], [":", "command"]],
  edit: [["Enter", "done"], ["Tab", "done, then add inside"], ["␣>␣", "children right here"], ["Esc", "undo changes"]],
  medit: [["Enter", "apply to all"], ["!cls", "removes a class"], ["Esc", "cancel"]],
  child: [["Enter", "add"], ["Tab", "add, then go inside it"], ["⇧Tab", "add, then add after it"], ["Esc", "cancel"]],
  sib: [["Enter", "add"], ["Tab", "add, then go inside it"], ["⇧Tab", "add another after"], ["Esc", "cancel"]],
  before: [["Enter", "add"], ["Esc", "cancel"]],
  cmd: [["Enter", "run"], ["|", "pipe into the next command"], ["Esc", "cancel"]],
};

/** "medit" is edit mode with several elements selected. */
const shownMode = (): string | null => {
  const m = app.bar.mode;
  return m === "edit" && (app.bar.base?.multi.length ?? 0) > 1 ? "medit" : m;
};

const motionKey = (t: readonly string[]): string => t.filter((x) => /^(in-|stg|loop-)/.test(strip(x))).join(" ");

/* ── mode chip, side info, key hints ── */
export function updateMode(): void {
  const el = $("#vMode"),
    m = shownMode();
  const st = cur();
  el.className = "vmode" + (m === "edit" || m === "medit" ? " insert" : m === "cmd" ? " cmd" : m === "child" ? " inside" : m === "sib" ? " after" : m === "before" ? " before" : "");
  el.innerHTML = (st.vim.rec ? `<i class="rec" title="Recording @${st.vim.rec.reg}"></i>` : "") + (m ? MODEL[m] : "NORMAL");
  const side: string[] = [];
  if (st.vim.rec) side.push(`rec @${st.vim.rec.reg}`);
  if (st.multi.length) side.push(`<b>${st.multi.length} selected</b>`);
  if (st.vim.count || st.vim.pending) side.push(st.vim.count + st.vim.pending);
  $("#vSide").innerHTML = side.join(" · ");
  const k = m ?? "idle";
  $("#bKeys").innerHTML =
    (KEYS[k] ?? []).map(([a, b]) => `<span><kbd>${a}</kbd>${b}</span>`).join("") +
    (k === "child" || k === "sib" ? `<span style="margin-left:auto">try <b class="k-kit">@card*2</b> or <b class="k-pat">btn</b> <b class="k-content">"Buy"</b></span>` : "");
}

/** Paints the coloured token overlay behind the input. */
function paintBar(): void {
  const spans = paint(bIn.value, app.bar.mode === "cmd" ? "cmd" : "edit", env(cur()));
  bHl.innerHTML = spans.map((s) => (s.cls ? `<span class="${s.cls}">${esc(s.text)}</span>` : esc(s.text))).join("");
  bHl.style.transform = `translateX(${-bIn.scrollLeft}px)`;
  updateMode();
}

/** With no bar open, the field shows the selection's classes. */
function idleBar(): void {
  if (app.bar.mode) return;
  const st = app.st;
  const f = find(st.doc, st.sel);
  bIn.value = st.multi.length > 1 ? "" : f ? f.node.t.join(" ") : "";
  bIn.placeholder = st.multi.length > 1 ? `${st.multi.length} elements selected · i to add classes to all` : f ? "" : "Click an element, or press j";
  app.bar.target = st.sel;
  paintBar();
  pop.hidden = true;
}
onRender(idleBar);
onRender(updateMode);

/* ── open, preview, commit, cancel ── */
export function openBar(mode: BarMode, seed?: string, clear?: boolean): void {
  let st = app.st;
  if (mode !== "cmd" && !st.doc.screens.length) {
    log("add a screen first: :new phone", "err");
    bIn.blur();
    return;
  }
  if (mode !== "cmd" && !find(st.doc, st.sel)) {
    const root = st.doc.screens[0]?.root.id ?? null;
    st = { ...st, sel: root };
    app.st = st;
  }
  const f = find(st.doc, st.sel);
  app.bar = { mode, base: st, made: [], match: [], target: st.sel, motion: f ? motionKey(f.node.t) : "", cancel: false };
  bIn.value = mode === "edit" && !clear && f && st.multi.length <= 1 ? (f.node.t.length ? f.node.t.join(" ") + " " : "") : "";
  if (seed) bIn.value += seed;
  bIn.placeholder =
    mode === "child" ? 'What goes inside? lip7, btn "Buy", @card*2 …'
    : mode === "sib" || mode === "before" ? "What goes next to it?"
    : shownMode() === "medit" ? `Classes to add to ${st.multi.length} elements · !cls removes`
    : mode === "cmd" ? ""
    : "Classes";
  bIn.focus();
  bIn.setSelectionRange(bIn.value.length, bIn.value.length);
  if (seed && mode !== "cmd") barInput();
  else {
    render();
    paintBar();
    if (mode === "cmd") showSuggest();
  }
}

function barInput(): void {
  const b = app.bar;
  if (!b.mode || !b.base) {
    paintBar();
    return;
  }
  const p = previewBar(b.base, b.mode, bIn.value);
  b.match = p.match;
  b.made = p.made;
  app.view = b.mode === "cmd" ? null : p.state;
  // Replay entrance motion when the motion classes being typed change.
  if (b.mode === "edit") {
    const f = find(p.state.doc, b.target);
    const mk = f ? motionKey(f.node.t) : "";
    if (mk !== b.motion) {
      b.motion = mk;
      if (mk && f) playIds(idsUnder(f.node));
    }
  } else if (b.mode !== "cmd") {
    const nodes = p.made.map((id) => find(p.state.doc, id)?.node).filter((n) => !!n);
    const mk = nodes.map((n) => motionKey(n.t)).join("|");
    if (mk !== b.motion) {
      b.motion = mk;
      playIds(nodes.flatMap(idsUnder));
    }
  }
  render();
  paintBar();
  showSuggest();
}

const idsUnder = (n: { id: string; k: { id: string; k: unknown[] }[] }): string[] => [n.id, ...n.k.flatMap((c) => idsUnder(c as never))];

function closeBar(): void {
  app.bar = { mode: null, base: null, made: [], match: [], target: null, motion: "", cancel: false };
  app.view = null;
  pop.hidden = true;
}

/** Enter (next = null), Tab ("child") or Shift-Tab ("sib"). */
export function commit(next: "child" | "sib" | null): void {
  const b = app.bar;
  if (!b.mode || !b.base) return;
  const mode = b.mode,
    base = b.base,
    text = bIn.value;
  const nothing = mode !== "edit" && mode !== "cmd" && !b.made.length;
  closeBar();
  if (nothing && !next) {
    bIn.blur();
    dispatch({ ...cancelBar(base), effects: [] });
    return;
  }
  if (!next) bIn.blur();
  dispatch(commitBar(base, mode, text, { next }));
}

/** Commits an open bar before something else takes over (a click elsewhere, a new screen…). */
export function commitIfOpen(): void {
  if (app.bar.mode) commit(null);
}

export function cancel(): void {
  const b = app.bar;
  if (!b.mode || !b.base) return;
  const base = b.base;
  closeBar();
  bIn.blur();
  dispatch(cancelBar(base));
}

onEffect("openBar", (e) => {
  // Synchronous: keys typed right after `:` or Tab must land in the field, not in normal mode.
  if (e.kind === "openBar") openBar(e.mode, e.seed, e.clear);
});

/* ── suggestions ── */
let SUG: { list: { k: string; d: string; full?: boolean }[]; i: number; start: number; end: number; pre: string; moved: boolean } = { list: [], i: 0, start: 0, end: 0, pre: "", moved: false };

function showSuggest(): void {
  if (!app.bar.mode) {
    pop.hidden = true;
    return;
  }
  const r = suggest({ text: bIn.value, cursor: bIn.selectionStart ?? bIn.value.length, mode: app.bar.mode, vocab: vocabFor(cur()) });
  SUG = { list: r.list, i: 0, start: r.start, end: r.end, pre: r.pre, moved: false };
  if (!r.list.length) {
    pop.hidden = true;
    return;
  }
  pop.innerHTML = r.list
    .map((s, i) => {
      const at = SUG.pre ? s.k.indexOf(SUG.pre) : -1;
      const code = at >= 0 && SUG.pre ? esc(s.k.slice(0, at)) + `<mark>${esc(SUG.pre)}</mark>` + esc(s.k.slice(at + SUG.pre.length)) : esc(s.k);
      const cls = s.full ? "k-pat" : (paint(s.k.replace(/^[/!]/, ""), "edit", env(cur()))[0]?.cls ?? "");
      return `<button type="button" role="option" data-i="${i}" aria-selected="${i === 0}" class="${cls}"><i></i><code>${code}</code><span>${esc(s.d)}</span></button>`;
    })
    .join("");
  pop.hidden = false;
}
function moveSug(d: number): void {
  SUG.i = (SUG.i + d + SUG.list.length) % SUG.list.length;
  SUG.moved = true;
  pop.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-selected", String(i === SUG.i)));
  pop.children[SUG.i]?.scrollIntoView({ block: "nearest" });
}
function acceptSug(i: number): void {
  const s = SUG.list[i];
  if (!s) return;
  const v = bIn.value;
  if (s.full) {
    bIn.value = s.k;
    bIn.setSelectionRange(s.k.length, s.k.length);
  } else {
    const head = v.slice(0, SUG.start) + s.k + " ",
      tail = v.slice(SUG.end).replace(/^ /, "");
    bIn.value = head + tail;
    bIn.setSelectionRange(head.length, head.length);
  }
  pop.hidden = true;
  barInput();
}

/** A class clicked in the Classes panel: kits go inside, everything else is added to the classes. */
export function insertToken(k: string): void {
  if (k[0] === "@" && app.bar.mode !== "child" && app.bar.mode !== "sib") {
    commitIfOpen();
    openBar("child", k + " ");
    return;
  }
  if (!app.bar.mode) openBar("edit");
  const v = bIn.value;
  bIn.value = v + (v && !/\s$/.test(v) ? " " : "") + k + " ";
  bIn.setSelectionRange(bIn.value.length, bIn.value.length);
  barInput();
  bIn.focus();
}

/** Removes the i-th class shown in the selection box while the bar is editing. */
export function dropTokenInBar(i: number): boolean {
  if (app.bar.mode !== "edit") return false;
  const t = lex(bIn.value);
  t.splice(i, 1);
  bIn.value = t.join(" ") + " ";
  barInput();
  return true;
}
/** The classes the selection box shows: live while editing. */
export function shownTokens(fallback: readonly string[]): string[] {
  if (app.bar.mode === "edit" && app.bar.target === app.st.sel) return lex(bIn.value).filter((t) => !/^[>+^()]/.test(t));
  return [...fallback];
}

/* ── input events ── */
bIn.addEventListener("input", barInput);
bIn.addEventListener("scroll", () => (bHl.style.transform = `translateX(${-bIn.scrollLeft}px)`));
bIn.addEventListener("keyup", (e) => {
  if (/^(Arrow(Left|Right)|Home|End)$/.test(e.key)) {
    paintBar();
    showSuggest();
  }
});
bIn.addEventListener("focus", () => {
  if (!app.bar.mode) openBar("edit");
});
bIn.addEventListener("keydown", (e) => {
  const open = !pop.hidden && SUG.list.length > 0;
  if (open && e.key === "ArrowDown") {
    moveSug(1);
    e.preventDefault();
    return;
  }
  if (open && e.key === "ArrowUp") {
    moveSug(-1);
    e.preventDefault();
    return;
  }
  if (e.key === "Escape") {
    e.preventDefault();
    if (open) {
      pop.hidden = true;
      return;
    }
    app.bar.cancel = true;
    cancel();
    return;
  }
  if (e.key === "Tab") {
    e.preventDefault();
    if (open && !e.shiftKey) {
      acceptSug(SUG.i);
      return;
    }
    if (app.bar.mode === "cmd" || shownMode() === "medit") return;
    commit(e.shiftKey ? "sib" : "child");
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    if (open && SUG.moved) {
      acceptSug(SUG.i);
      return;
    }
    commit(null);
    return;
  }
  if (app.bar.mode === "cmd" && e.key === "Backspace" && (bIn.value === ":" || bIn.value === "/")) {
    e.preventDefault();
    cancel();
  }
});
bIn.addEventListener("blur", () => {
  if (app.bar.mode && !app.bar.cancel) commit(null);
});
pop.addEventListener("pointerdown", (e) => e.preventDefault());
pop.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
  if (b) acceptSug(+(b.dataset.i ?? 0));
});
$("#logBtn").addEventListener("click", () => {
  const o = $("#bar").classList.toggle("logopen");
  $("#logBtn").setAttribute("aria-pressed", String(o));
});
