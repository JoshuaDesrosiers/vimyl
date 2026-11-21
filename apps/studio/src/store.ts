import { newState, deserialize, sampleDoc, esc } from "@vimyl/core";
import type { BarMode, EditorState, Effect, Log, RunState, Step } from "@vimyl/core";

export const $ = <T extends HTMLElement = HTMLElement>(s: string): T => document.querySelector(s) as T;
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export const SAVEKEY = "vimyl-studio-v1";
/** The mockup's save key. Its saves still load. */
const OLDKEY = "griddle-type-v2";
/** Saves made under earlier names (Griddle, Viddle, Viddl, Vimo). */
const PREVKEY = "griddle-studio-v1";
const PREVKEY2 = "viddle-studio-v1";
const PREVKEY3 = "viddl-studio-v1";
const PREVKEY4 = "vimo-studio-v1";

/** Everything the studio keeps that is not the document. */
export interface App {
  /** The committed editor state. */
  st: EditorState;
  /** The state being shown while the bar previews a typed line. */
  view: EditorState | null;
  bar: { mode: BarMode | null; base: EditorState | null; made: string[]; match: string[]; target: string | null; motion: string; cancel: boolean };
  vp: { x: number; y: number; s: number };
  tab: "classes" | "style" | "data" | "raw";
  lw: number;
  rw: number;
  /** Entrance animations play for these ids (null = every id) until `until`. */
  play: { ids: Set<string> | null; until: number } | null;
  run: (RunState & { start: string }) | null;
  hidden: Set<string>;
  hov: string | null;
}

function boot(): EditorState {
  for (const key of [SAVEKEY, PREVKEY4, PREVKEY3, PREVKEY2, PREVKEY, OLDKEY]) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const r = deserialize(raw);
      if (r.ok) return newState(r.doc);
    } catch {
      /* private mode or bad save: fall through */
    }
  }
  return newState(sampleDoc());
}

export const app: App = {
  st: boot(),
  view: null,
  bar: { mode: null, base: null, made: [], match: [], target: null, motion: "", cancel: false },
  vp: { x: 0, y: 0, s: 0.6 },
  tab: "classes",
  lw: 252,
  rw: 304,
  play: null,
  run: null,
  hidden: new Set(),
  hov: null,
};

/** The state on screen: the bar preview while typing, otherwise the committed state. */
export const cur = (): EditorState => app.view ?? app.st;

/* ── log and toast ── */
const LOG: Log[] = [];
export function log(text: string, tone: Log["tone"] = "info"): void {
  LOG.push({ text, tone });
  if (LOG.length > 120) LOG.shift();
  const el = $("#clog");
  el.innerHTML = LOG.slice(-40)
    .map((x) => `<div class="${x.tone === "info" ? "" : x.tone}">${esc(x.text)}</div>`)
    .join("");
  el.scrollTop = el.scrollHeight;
}
let toastT = 0;
export function toast(t: string): void {
  const el = $("#toast");
  el.textContent = t;
  el.hidden = false;
  clearTimeout(toastT);
  toastT = window.setTimeout(() => (el.hidden = true), 1600);
}

/* ── render scheduling: modules register their painters ── */
const painters: (() => void)[] = [];
export const onRender = (fn: () => void): void => {
  painters.push(fn);
};
export function render(): void {
  for (const p of painters) p();
}
let rq = 0;
export function schedRender(): void {
  if (rq) return;
  rq = requestAnimationFrame(() => {
    rq = 0;
    render();
  });
}

/* ── effects: modules register handlers by kind ── */
type Handler = (e: Effect) => void;
const handlers: Partial<Record<Effect["kind"], Handler>> = {};
export const onEffect = (kind: Effect["kind"], fn: Handler): void => {
  handlers[kind] = fn;
};

/**
 * Applies a core step: takes its state, shows its logs, renders, then runs its effects.
 * Returns the step's ok flag.
 */
export function dispatch(step: Step, opts: { quiet?: boolean; noRender?: boolean } = {}): boolean {
  app.st = step.state;
  if (!opts.quiet) for (const l of step.logs) log(l.text, l.tone);
  if (!opts.noRender) render();
  for (const e of step.effects) handlers[e.kind]?.(e);
  return step.ok;
}

/* ── animation gate ── */
/**
 * Elements a data change just revealed (hidden before, shown now), plus everything inside them.
 * Only these play their entrance animation on a redraw; elements that stayed visible stay still.
 */
export function revealed(
  root: { id: string; k: unknown[] },
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>();
  const w = (n: { id: string; k: unknown[] }, on: boolean): void => {
    const now = on || (before.has(n.id) && !after.has(n.id));
    if (now) out.add(n.id);
    for (const c of n.k) w(c as { id: string; k: unknown[] }, now);
  };
  w(root, false);
  return out;
}
export function playIds(ids: Iterable<string> | null, ms = 1800): void {
  app.play = { ids: ids ? new Set(ids) : null, until: performance.now() + ms };
}
export function animIds(st: EditorState): Set<string> | undefined {
  const p = app.play;
  if (!p || performance.now() > p.until) return undefined;
  if (p.ids) return p.ids;
  const all = new Set<string>();
  const w = (n: { id: string; k: { id: string; k: unknown[] }[] }): void => {
    all.add(n.id);
    n.k.forEach((c) => w(c as never));
  };
  for (const sc of st.doc.screens) w(sc.root as never);
  return all;
}
