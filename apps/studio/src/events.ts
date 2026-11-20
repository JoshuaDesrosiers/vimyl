import { applyAction, bindText, eventActions, keyName } from "@griddle/core";
import type { Compiled, EventOn, RunState, Screen } from "@griddle/core";
import { $, app } from "./store";

/*
 * Run-only event classes: focus, focus-lost, hover, hover-lost, hold, dbl, seen, after, every, key and type-bind.
 * The player calls `wire` after every render, and `resetEvents` when a screen is shown fresh or the run stops.
 */

type Hooks = {
  compileOf: (id: string) => Compiled | null;
  step: (res: { run: RunState; log: string; ok: boolean }, tr: string) => void;
  redraw: () => void;
};
let hooks: Hooks | null = null;
export function initEvents(h: Hooks): void {
  hooks = h;
}

const pStage = $("#pStage");
/** Shown elements that carry events or a bind, with their compiled classes. */
let live = new Map<string, Compiled>();
let afterTimers: number[] = [];
const everyTimers = new Map<string, number>();
let seen = new Set<string>();
let io: IntersectionObserver | null = null;
let hoverIds: string[] = [];
let focusIds: string[] = [];
let restoring = false;
let holdTimer = 0;
let holdAt = { x: 0, y: 0 };
/** Set when a hold fired, so the pointerup that ends it is not also a tap. */
export let holdFired = false;
/** Set when a double tap fired, so its second tap is not also a click. */
export let dblFired = false;

function run(c: Compiled, list: { actions: ReturnType<typeof eventActions>[number]["actions"] }[]): void {
  for (const ev of list)
    for (const a of ev.actions) {
      const r = app.run;
      if (!r || !hooks) return;
      hooks.step(applyAction(a, r, app.st.doc, c.tr), c.tr ?? "push");
    }
}

/** Fires every action of the element's events of kind `on` (and key `key`). */
function fire(id: string, on: EventOn, key?: string): boolean {
  const c = live.get(id);
  if (!c) return false;
  const list = eventActions(c, on, key);
  if (!list.length) return false;
  run(c, list);
  return true;
}
const has = (id: string, on: EventOn): boolean => !!live.get(id)?.events.some((e) => e.on === on);

const chainOf = (t: EventTarget | null): string[] => {
  const out: string[] = [];
  let x = t instanceof Element ? t.closest<HTMLElement>(".nd") : null;
  while (x && pStage.contains(x)) {
    out.push(x.dataset.id ?? "");
    x = x.parentElement?.closest<HTMLElement>(".nd") ?? null;
  }
  return out;
};
const curEl = (): Element | null => pStage.lastElementChild;
const elOf = (id: string): HTMLElement | null => curEl()?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`) ?? null;

/** Clears every timer and observer. */
export function resetEvents(): void {
  afterTimers.forEach(clearTimeout);
  afterTimers = [];
  everyTimers.forEach(clearInterval);
  everyTimers.clear();
  seen = new Set();
  io?.disconnect();
  io = null;
  live = new Map();
  hoverIds = [];
  focusIds = [];
}

/**
 * Syncs events with what is shown now. `appeared` holds the ids that just appeared
 * (the whole screen on a fresh show, the revealed ids on a redraw); their `after-` timers start.
 */
export function wire(sc: Screen, hidden: ReadonlySet<string>, appeared: ReadonlySet<string>): void {
  const h = hooks;
  if (!h) return;
  const next = new Map<string, Compiled>();
  const walk = (n: Screen["root"], off: boolean): void => {
    const o = off || hidden.has(n.id);
    if (!o) {
      const c = h.compileOf(n.id);
      if (c && (c.events.length || c.bind)) next.set(n.id, c);
    }
    n.k.forEach((k) => walk(k, o));
  };
  walk(sc.root, false);
  live = next;

  for (const [id, c] of live) {
    if (appeared.has(id))
      for (const e of c.events)
        if (e.on === "after") {
          const t = window.setTimeout(() => {
            afterTimers = afterTimers.filter((x) => x !== t);
            const now = live.get(id);
            if (now) run(now, eventActions({ events: [e] }, "after"));
          }, e.ms ?? 0);
          afterTimers.push(t);
        }
    const ev = c.events.find((e) => e.on === "every");
    if (ev && !everyTimers.has(id))
      everyTimers.set(
        id,
        window.setInterval(() => {
          if (live.has(id)) fire(id, "every");
        }, Math.max(100, ev.ms ?? 1000)),
      );
  }
  for (const [id, t] of everyTimers)
    if (!live.has(id)) {
      clearInterval(t);
      everyTimers.delete(id);
    }

  io?.disconnect();
  const root = curEl()?.querySelector<HTMLElement>(".dev>.nd") ?? null;
  io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        const id = (en.target as HTMLElement).dataset.id ?? "";
        if (en.isIntersecting && !seen.has(id)) {
          seen.add(id);
          fire(id, "seen");
        }
      }
    },
    { root, threshold: 0.4 },
  );
  for (const id of live.keys())
    if (has(id, "seen") && !seen.has(id)) {
      const el = elOf(id);
      if (el) io.observe(el);
    }
}

/* ── focus and hover: diff chains of ids, so redraws don't refire ── */
function diffFire(prev: string[], next: string[], on: EventOn, lost: EventOn): void {
  for (const id of prev) if (!next.includes(id)) fire(id, lost);
  for (const id of next) if (!prev.includes(id)) fire(id, on);
}
pStage.addEventListener("focusin", (e) => {
  if (restoring) return;
  const prev = focusIds;
  focusIds = chainOf(e.target).filter((id) => live.has(id));
  diffFire(prev, focusIds, "focus", "focuslost");
});
pStage.addEventListener("focusout", (e) => {
  if (restoring) return;
  const to = (e as FocusEvent).relatedTarget as Node | null;
  if (to && pStage.contains(to)) return; // focusin handles the move
  const prev = focusIds;
  focusIds = [];
  diffFire(prev, [], "focus", "focuslost");
});
pStage.addEventListener("pointerover", (e) => {
  const prev = hoverIds;
  hoverIds = chainOf(e.target).filter((id) => live.has(id));
  diffFire(prev, hoverIds, "hover", "hoverlost");
});
// Redraws replace the nodes under the pointer, so pStage may never see pointerleave: watch the whole page.
addEventListener("pointerover", (e) => {
  if (!hoverIds.length || pStage.contains(e.target as Node)) return;
  // A removed node re-targets the event to an ancestor outside the stage; trust the real point instead.
  const at = document.elementFromPoint(e.clientX, e.clientY);
  if (at && pStage.contains(at)) return;
  const prev = hoverIds;
  hoverIds = [];
  diffFire(prev, [], "hover", "hoverlost");
});

/* ── hold and double tap ── */
pStage.addEventListener("pointerdown", (e) => {
  holdFired = false;
  dblFired = false;
  clearTimeout(holdTimer);
  const id = chainOf(e.target).find((i) => has(i, "hold"));
  if (!id) return;
  holdAt = { x: e.clientX, y: e.clientY };
  holdTimer = window.setTimeout(() => {
    holdFired = true;
    fire(id, "hold");
  }, 500);
});
pStage.addEventListener("pointermove", (e) => {
  if (Math.hypot(e.clientX - holdAt.x, e.clientY - holdAt.y) > 8) clearTimeout(holdTimer);
});
addEventListener("pointerup", () => clearTimeout(holdTimer));
// A tap redraws, so the second tap lands on a new node and the browser's dblclick never fires: match ids instead.
let lastTap = { id: "", t: 0 };
pStage.addEventListener("pointerup", (e) => {
  const id = chainOf(e.target).find((i) => has(i, "dbl"));
  if (!id) return;
  const now = performance.now();
  if (lastTap.id === id && now - lastTap.t < 350) {
    lastTap = { id: "", t: 0 };
    dblFired = true;
    fire(id, "dbl");
  } else lastTap = { id, t: now };
});

/* ── type-KEY: editable text bound to data ── */
pStage.addEventListener("input", (e) => {
  const t = e.target as HTMLElement;
  if (!t.classList?.contains("bind") || !app.run || !hooks) return;
  app.run = { ...bindText(app.run, t.dataset.bind ?? "", t.textContent ?? ""), start: app.run.start };
  hooks.redraw(); // redraw keeps focus and the caret
});

/** What had focus before a redraw, so it can be put back after. */
export function captureFocus(): { id: string; key: string | null; off: number } | null {
  const a = document.activeElement as HTMLElement | null;
  if (!a || !pStage.contains(a)) return null;
  // Chrome fires focusout when the redraw removes the focused node; ignore it until restoreFocus.
  restoring = true;
  const key = a.classList.contains("bind") ? (a.dataset.bind ?? "") : null;
  const sel = getSelection();
  const off = key !== null && sel && sel.rangeCount ? sel.getRangeAt(0).startOffset : 0;
  return { id: chainOf(a)[0] ?? "", key, off };
}
export function restoreFocus(f: ReturnType<typeof captureFocus>): void {
  if (!f) return;
  const host = elOf(f.id);
  const el = f.key !== null ? host?.querySelector<HTMLElement>(`.bind[data-bind="${CSS.escape(f.key)}"]`) : host;
  if (!el) {
    // The focused element is gone (hidden by this change): that is a real focus loss.
    restoring = false;
    const prev = focusIds;
    focusIds = [];
    diffFire(prev, [], "focus", "focuslost");
    return;
  }
  el.focus({ preventScroll: true });
  if (f.key !== null) {
    const tn = el.firstChild;
    const r = document.createRange();
    if (tn) r.setStart(tn, Math.min(f.off, tn.textContent?.length ?? 0));
    else r.setStart(el, 0);
    r.collapse(true);
    const s = getSelection();
    s?.removeAllRanges();
    s?.addRange(r);
  }
  restoring = false;
}

/**
 * Keys while running. Returns true when the key was handled here, so the player keys
 * (Esc stop, Backspace back, R restart) don't also run.
 */
export function runKey(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement;
  const name = keyName(e.key);
  if (t?.classList?.contains("bind")) {
    if (e.key === "Escape") t.blur();
    if (e.key === "Enter" && name) fireKey(name);
    if (e.key === "Escape" || e.key === "Enter") e.preventDefault();
    return true; // typing into a field
  }
  if (!name || !fireKey(name)) return false;
  e.preventDefault();
  return true;
}
function fireKey(name: string): boolean {
  let hit = false;
  for (const [id, c] of [...live]) if (c.events.some((ev) => ev.on === "key" && ev.key === name)) hit = fire(id, "key", name) || hit;
  return hit;
}
