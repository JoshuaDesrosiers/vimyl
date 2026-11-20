import { startRun as coreStart, renderScreen, compile, env, find, resolveTap, resolveSwipe, applyAction, dataDiff, screenOf, esc, TRMAP } from "@griddle/core";
import type { Compiled, RunState, Screen } from "@griddle/core";
import { $, app, log, onEffect, render, revealed } from "./store";
import { commitIfOpen } from "./bar";
import { ensureFont } from "./fonts";
import { captureFocus, dblFired, holdFired, initEvents, resetEvents, restoreFocus, wire } from "./events";

const player = $("#player");
const pStage = $("#pStage");
let k = 1;
let lastData: Record<string, unknown> = {};

const screenById = (id: string): Screen | undefined => app.st.doc.screens.find((s) => s.id === id);

/** Opens the player on a screen (default: the selection's screen). */
export function startRun(screenId: string | null): void {
  commitIfOpen();
  const sc = screenId ? screenById(screenId) : screenOf(app.st);
  if (!sc) {
    log("add a screen first: :new phone", "err");
    return;
  }
  const run = coreStart(app.st.doc, sc.id);
  app.run = { ...run, start: sc.id };
  player.hidden = false;
  pStage.innerHTML = "";
  lastData = { ...run.data };
  log(`▶ running from ${sc.name}`, "ok");
  show("fade");
}
onEffect("run", (e) => {
  if (e.kind === "run") startRun(e.screenId);
});

export function closeRun(): void {
  resetEvents();
  app.run = null;
  player.hidden = true;
  pStage.innerHTML = "";
  log("■ stopped");
  render();
}

/** What was hidden in the last player render, so a redraw can animate only what it reveals. */
let shownHidden = new Set<string>();
function screenHTML(run: RunState, anim: boolean): { html: string; css: string; appeared: Set<string> } {
  const sc = screenById(run.screenId);
  if (!sc) return { html: "", css: "", appeared: new Set() };
  let ids: Set<string> | undefined;
  if (anim) {
    ids = new Set<string>();
    const w = (n: Screen["root"]): void => {
      ids?.add(n.id);
      n.k.forEach(w);
    };
    w(sc.root);
  }
  let r = renderScreen(sc, { doc: app.st.doc, run, animIds: ids });
  let appeared = ids ?? new Set<string>();
  if (!anim) {
    // A redraw: only elements this change revealed animate in.
    const rev = revealed(sc.root, shownHidden, r.hidden);
    if (rev.size) r = renderScreen(sc, { doc: app.st.doc, run, animIds: rev });
    appeared = rev;
  }
  shownHidden = r.hidden;
  r.fonts.forEach(ensureFont);
  // The editor canvas behind the player renders the same ids with the document's data;
  // scoping to #pStage makes the run's rules win.
  return { html: r.html, css: r.css.replace(/#n-/g, "#pStage #n-"), appeared };
}

/** Shows the current run screen, with a transition. */
function show(tr: string): void {
  const run = app.run;
  if (!run) return;
  const sc = screenById(run.screenId);
  if (!sc) return;
  resetEvents();
  const { html, css, appeared } = screenHTML(run, true);
  const el = document.createElement("div");
  el.className = "pdev";
  el.innerHTML = `<style>${css}</style>${html}`;
  const old = [...pStage.children] as HTMLElement[];
  if (tr && tr !== "none" && old.length) {
    el.classList.add("in-" + tr);
    old.forEach((o) => {
      o.className = "pdev out-" + tr;
      setTimeout(() => o.remove(), 440);
    });
  } else old.forEach((o) => o.remove());
  pStage.appendChild(el);
  sizePlayer(sc);
  updatePbar();
  wire(sc, shownHidden, appeared);
}

/** Redraws the current screen in place after a data change (keeps its scroll). */
function redraw(): void {
  const run = app.run;
  const curEl = pStage.lastElementChild as HTMLElement | null;
  if (!run || !curEl) return;
  const rt = curEl.querySelector<HTMLElement>(".dev>.nd"),
    st = rt ? rt.scrollTop : 0;
  const focus = captureFocus();
  const { html, css, appeared } = screenHTML(run, false);
  curEl.innerHTML = `<style>${css}</style>${html}`;
  const rt2 = curEl.querySelector<HTMLElement>(".dev>.nd");
  if (rt2) rt2.scrollTop = st;
  restoreFocus(focus);
  updatePbar();
  const sc = screenById(run.screenId);
  if (sc) wire(sc, shownHidden, appeared);
}

function sizePlayer(sc: Screen): void {
  k = Math.min((innerWidth - 48) / sc.w, (innerHeight - 140) / sc.h, 1);
  pStage.style.width = sc.w + "px";
  pStage.style.height = sc.h + "px";
  pStage.style.transform = `scale(${k})`;
  pStage.className = "pstage " + sc.dev;
  $("#pFrame").style.width = sc.w * k + "px";
  $("#pFrame").style.height = sc.h * k + "px";
}

function updatePbar(): void {
  const run = app.run;
  if (!run) return;
  $("#pName").textContent = screenById(run.screenId)?.name ?? "";
  ($("#pBack") as HTMLButtonElement).disabled = !run.history.length;
  const changed = new Set(dataDiff(lastData as never, run.data));
  $("#pData").innerHTML = Object.entries(run.data)
    .map(([key, v]) => `<span class="${changed.has(key) ? "flash" : ""}">${esc(key)} <i>${esc(JSON.stringify(v))}</i></span>`)
    .join("");
  lastData = { ...run.data };
}

/** Applies one action result: navigation shows a new screen, data changes redraw. */
function step(res: { run: RunState; log: string; ok: boolean }, tr: string): void {
  const before = app.run;
  if (!before) return;
  app.run = { ...res.run, start: before.start };
  if (res.log) log(res.log, res.ok ? "info" : "err");
  if (res.run.screenId !== before.screenId || res.run.replay !== before.replay) show(res.run.replay !== before.replay && res.run.screenId === before.screenId ? "none" : tr);
  else redraw();
}

function compileOf(id: string): Compiled | null {
  const f = find(app.st.doc, id);
  if (!f || !app.run) return null;
  const doc = app.st.doc;
  return compile(f.node, { ...env(app.st), dark: doc.dark, lofi: doc.lofi, dev: f.screen.dev, w: f.screen.w, data: app.run.data, style: doc.style });
}

export function goBack(): void {
  const run = app.run;
  if (!run || !run.history.length) return;
  step(applyAction({ kind: "back" }, run, app.st.doc), "back");
}

/* ── pointer: taps and swipes, with scrolling inside the screen ── */
let pd: { x: number; y: number; t: HTMLElement; root: HTMLElement | null; st: number; scrolled: boolean } | null = null;
const chainOf = (t: HTMLElement): string[] => {
  const chain: string[] = [];
  let x: HTMLElement | null = t.closest(".nd");
  while (x && pStage.contains(x)) {
    chain.push(x.dataset.id ?? "");
    x = x.parentElement?.closest<HTMLElement>(".nd") ?? null;
  }
  return chain;
};
pStage.addEventListener("pointerdown", (e) => {
  const t = e.target as HTMLElement;
  const root = t.closest<HTMLElement>(".dev>.nd");
  pd = { x: e.clientX, y: e.clientY, t, root, st: root ? root.scrollTop : 0, scrolled: false };
});
pStage.addEventListener("pointermove", (e) => {
  if (!pd || !pd.root) return;
  const dx = (e.clientX - pd.x) / k,
    dy = (e.clientY - pd.y) / k;
  if (!pd.scrolled) {
    if (Math.abs(dy) < 8 || Math.abs(dy) < Math.abs(dx)) return;
    // Vertical swipes on an element win over scrolling.
    for (const id of chainOf(pd.t)) {
      const R = compileOf(id);
      if (R && (R.swipe.su || R.swipe.sd)) return;
    }
    if (pd.root.scrollHeight <= pd.root.clientHeight) return;
    pd.scrolled = true;
  }
  pd.root.scrollTop = pd.st - dy;
});
pStage.addEventListener("pointerup", (e) => {
  const d = pd;
  pd = null;
  const run = app.run;
  if (!d || d.scrolled || !run || holdFired || dblFired) return;
  const dx = (e.clientX - d.x) / k,
    dy = (e.clientY - d.y) / k;
  // A redraw between down and up (a focus event, a timer) detaches the pressed node; use what is under the pointer now.
  const t = d.t.isConnected ? d.t : (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null);
  const chain = t ? chainOf(t) : [];
  if (Math.max(Math.abs(dx), Math.abs(dy)) > 12) {
    const sw = resolveSwipe(chain, compileOf, dx, dy);
    if (sw) {
      log(`swipe ${sw.dir}`);
      step(applyAction(sw.action, run, app.st.doc, sw.tr), sw.tr ?? TRMAP[sw.dir] ?? "push");
    }
    return;
  }
  const tap = resolveTap(chain, compileOf);
  if (!tap) return;
  const go = (): void => {
    for (const a of tap.actions) {
      const r = app.run;
      if (!r) return;
      step(applyAction(a, r, app.st.doc, tap.tr), tap.tr ?? "push");
    }
  };
  if (tap.delay) setTimeout(go, tap.delay);
  else go();
});

initEvents({ compileOf, step, redraw });

$("#pClose").addEventListener("click", closeRun);
$("#pBack").addEventListener("click", goBack);
$("#pRestart").addEventListener("click", () => restart());
export function restart(): void {
  if (!app.run) return;
  startRun(app.run.start);
}
addEventListener("resize", () => {
  const sc = app.run && screenById(app.run.screenId);
  if (sc) sizePlayer(sc);
});
