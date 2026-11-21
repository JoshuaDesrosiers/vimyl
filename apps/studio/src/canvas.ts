import {
  renderScreen,
  renderUserCSS,
  find,
  esc,
  DEVS,
  moveScreen,
  resizeScreen,
  devFor,
  dropScreen,
  normScreens,
  nameOf,
  devIco,
  bpOf,
  renameScreen,
  setUrl,
  resetScreenSize,
  setAt,
} from "@griddle/core";
import type { EditorState, Screen } from "@griddle/core";
import { $, app, clamp, cur, dispatch, log, onRender, animIds, schedRender, onEffect, render, revealed } from "./store";
import { commitIfOpen, openBar, barField } from "./bar";
import { ensureFont } from "./fonts";
import { addFiles } from "./images";

const world = $("#world");
const vp = $("#vp");

/* ── world ── */
function paintWorld(): void {
  const st = cur();
  const sel = find(st.doc, st.sel);
  const anim = animIds(st);
  const css: string[] = [];
  const prevHidden = app.hidden;
  app.hidden = new Set();
  const opts = {
    doc: st.doc,
    run: null,
    sel: st.sel,
    multi: st.multi,
    state: st.state,
    match: new Set(app.bar.match),
    tgt: app.bar.mode && app.bar.mode !== "edit" && app.bar.mode !== "cmd" ? app.bar.target : null,
    made: new Set(app.bar.made),
    animIds: anim,
  };
  let html = "";
  st.doc.screens.forEach((sc, si) => {
    let r = renderScreen(sc, opts);
    // Elements a change just revealed animate in; elements that stayed visible stay still.
    const rev = revealed(sc.root, prevHidden, r.hidden);
    if (rev.size) {
      const ids = new Set([...(anim ?? []), ...rev]);
      r = renderScreen(sc, { ...opts, animIds: ids });
    }
    // Scoped to #world so these rules never reach the run player, which shows the same ids.
    css.push(r.css.replace(/#n-/g, "#world #n-"));
    r.hidden.forEach((id) => app.hidden.add(id));
    r.fonts.forEach(ensureFont);
    html +=
      `<figure class="scr${sel && sel.screen.id === sc.id ? " cur" : ""}" data-s="${si}" style="left:${sc.x}px;top:${sc.y}px">` +
      `<figcaption data-root="${sc.root.id}" title="Drag to move · double-click to rename"><span class="ms capi">${devIco(sc.dev)}</span><span class="capn">${esc(sc.name)}</span> <span class="capm">${sc.w}×${sc.h} · ${bpOf(sc.w)}</span>` +
      (`<button class="capx" data-delscr="${si}" title="Delete screen (:drop)" aria-label="Delete ${esc(sc.name)}"><span class="ms">delete</span></button>`) +
      `</figcaption>${r.html}` +
      `<i class="rz rz-r" data-rz="r" data-s="${si}" title="Drag to resize width"></i><i class="rz rz-b" data-rz="b" data-s="${si}" title="Drag to resize height"></i><i class="rz rz-c" data-rz="c" data-s="${si}" title="Drag to resize · double-click to reset"></i></figure>`;
  });
  const scroll: Record<string, number> = {};
  world.querySelectorAll<HTMLElement>(".dev>.nd").forEach((r) => (scroll[r.dataset.id ?? ""] = r.scrollTop));
  world.innerHTML = html;
  worldSize(st);
  emptyHint(!st.doc.screens.length);
  $("#gen").textContent = css.join("\n");
  $("#ucss").textContent = renderUserCSS(st.doc);
  world.querySelectorAll<HTMLElement>(".dev>.nd").forEach((r) => {
    const v = scroll[r.dataset.id ?? ""];
    if (v) r.scrollTop = v;
  });
  if (st.sel !== lastReveal) {
    lastReveal = st.sel;
    reveal();
  }
  applyVP();
  fixDraw();
  // Keep re-rendering while entrance animations are gated on, so they switch off cleanly.
  if (app.play && performance.now() < app.play.until) {
    clearTimeout(playT);
    playT = window.setTimeout(() => {
      app.play = null;
    }, app.play.until - performance.now() + 50);
  }
}
let playT = 0;
let lastReveal: string | null = null;
onRender(paintWorld);

/** With no screens, the canvas says how to add one. */
const hint = document.createElement("div");
hint.className = "emptyhint";
hint.innerHTML = `<span class="ms">add_box</span><b>No screens yet</b><small>Press <kbd>+</kbd> up top, or type <kbd>:new phone</kbd>, <kbd>:new tablet</kbd>, <kbd>:new desktop</kbd> or <kbd>:new canvas</kbd></small>`;
hint.style.cssText = "position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:8px;color:var(--text-3);font-size:13px;text-align:center;pointer-events:none";
vp.appendChild(hint);
function emptyHint(on: boolean): void {
  hint.hidden = !on;
}

function worldSize(st: EditorState): void {
  let w = 0,
    h = 0;
  for (const sc of st.doc.screens) {
    w = Math.max(w, sc.x + sc.w + 60);
    h = Math.max(h, sc.y + sc.h + 90);
  }
  world.style.width = w + "px";
  world.style.height = h + "px";
}

/** Scrolls a screen so the selected element is in view. */
function reveal(): void {
  const st = cur();
  const el = st.sel ? document.getElementById("n-" + st.sel) : null;
  if (!el) return;
  const root = el.closest<HTMLElement>(".dev>.nd");
  if (!root || root === el) return;
  const er = el.getBoundingClientRect(),
    rr = root.getBoundingClientRect();
  if (!er.height) return;
  if (er.top < rr.top + 50 || er.bottom > rr.bottom - 20) root.scrollTop += (er.top - rr.top - 90) / app.vp.s;
}

/* ── viewport ── */
export function applyVP(): void {
  const { x, y, s } = app.vp;
  world.style.transform = `translate(${x}px,${y}px) scale(${s})`;
  const g = 24 * s;
  vp.style.backgroundSize = `${g}px ${g}px`;
  vp.style.backgroundPosition = `${x}px ${y}px`;
  $("#zoomv").textContent = Math.round(s * 100) + "%";
  placeTag();
}

export function placeTag(text?: string): void {
  const tag = $("#seltag");
  const st = cur();
  const el = st.sel ? document.getElementById("n-" + st.sel) : null;
  if (!el || el.getClientRects().length === 0) {
    tag.hidden = true;
    return;
  }
  const f = find(st.doc, st.sel);
  if (!f) {
    tag.hidden = true;
    return;
  }
  const r = el.getBoundingClientRect();
  const rt = el.closest(".dev>.nd");
  if (rt && rt !== el) {
    const rr = rt.getBoundingClientRect();
    if (r.bottom < rr.top || r.top > rr.bottom) {
      tag.hidden = true;
      return;
    }
  }
  tag.hidden = false;
  tag.textContent = text ?? nameOf(f.node) + (st.state !== "idle" ? " · " + { hov: "hover", prs: "press", on: "on" }[st.state] : "");
  tag.style.left = Math.max(4, r.left) + "px";
  tag.style.top = Math.max(26, r.top) + "px";
}

const panelW = (): { l: number; r: number } => ({ l: innerWidth > 1100 ? app.lw + 24 : 12, r: innerWidth > 820 ? app.rw + 24 : 12 });

export function fit(): void {
  const W = innerWidth,
    H = innerHeight,
    { l, r } = panelW(),
    t = 64,
    b = 170;
  const ww = world.offsetWidth,
    wh = world.offsetHeight;
  if (!ww || !wh) return;
  const s = clamp(Math.min((W - l - r) / ww, (H - t - b) / wh), 0.15, 1.2);
  app.vp = { s, x: l + (W - l - r - ww * s) / 2, y: t + (H - t - b - wh * s) / 2 };
  applyVP();
}

export function center(): void {
  const st = cur();
  const el = st.sel ? document.getElementById("n-" + st.sel) : null;
  if (!el) return;
  const r = el.getBoundingClientRect(),
    { l, r: rr } = panelW();
  const cx = l + (innerWidth - l - rr) / 2,
    cy = 64 + (innerHeight - 64 - 170) / 2;
  app.vp.x += cx - (r.left + r.width / 2);
  app.vp.y += cy - (r.top + r.height / 2);
  applyVP();
}

export function zoomBy(f: number): void {
  const cx = innerWidth / 2,
    cy = innerHeight / 2,
    s = app.vp.s,
    s2 = clamp(s * f, 0.12, 3);
  app.vp.x = cx - (cx - app.vp.x) * (s2 / s);
  app.vp.y = cy - (cy - app.vp.y) * (s2 / s);
  app.vp.s = s2;
  applyVP();
}

onEffect("fit", () => requestAnimationFrame(fit));
onEffect("center", () => requestAnimationFrame(center));

/* ── selection ── */
/** Core never mutates a state, so selection changes are shallow copies. */
export function setSel(id: string | null): void {
  app.st = { ...app.st, sel: id, multi: [], state: "idle" };
  render();
}
export function selectId(id: string, shift = false): void {
  commitIfOpen();
  if (shift) {
    const multi = [...app.st.multi];
    if (!multi.length && app.st.sel) multi.push(app.st.sel);
    const i = multi.indexOf(id);
    if (i >= 0) multi.splice(i, 1);
    else multi.push(id);
    app.st = { ...app.st, sel: id, multi };
    render();
    return;
  }
  setSel(id);
}

/* ── renaming a screen in place ── */
export function renameIn(sc: Screen, host: Element | null): void {
  if (!host) return;
  const old = sc.name;
  host.innerHTML = `<input class="capin" value="${esc(old)}" spellcheck="false" aria-label="Screen name">`;
  const i = host.querySelector("input") as HTMLInputElement;
  i.style.width = Math.max(80, old.length * 9 + 24) + "px";
  i.focus();
  i.select();
  let fin = false;
  const end = (ok: boolean): void => {
    if (fin) return;
    fin = true;
    const v = i.value.trim();
    if (ok && v && v !== old) dispatch(renameScreen(app.st, sc.id, v));
    else render();
  };
  i.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      end(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      end(false);
    }
  });
  i.addEventListener("input", () => (i.style.width = Math.max(80, i.value.length * 9 + 24) + "px"));
  i.addEventListener("blur", () => end(true));
  i.addEventListener("pointerdown", (e) => e.stopPropagation());
  i.addEventListener("dblclick", (e) => e.stopPropagation());
}

/** Edits a desktop screen's address bar in place (double-click it). Empty clears it back to the default. */
function urlIn(sc: Screen, host: HTMLElement): void {
  const old = sc.url ?? "";
  host.innerHTML = `<input class="urlin" value="${esc(old || host.textContent || "")}" spellcheck="false" aria-label="Address bar">`;
  const i = host.querySelector("input") as HTMLInputElement;
  i.focus();
  i.select();
  let fin = false;
  const end = (ok: boolean): void => {
    if (fin) return;
    fin = true;
    const v = i.value.trim();
    if (ok && v !== old) dispatch(setUrl(app.st, sc.id, v));
    else render();
  };
  i.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      end(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      end(false);
    }
  });
  i.addEventListener("blur", () => end(true));
  i.addEventListener("pointerdown", (e) => e.stopPropagation());
}
vp.addEventListener("dblclick", (e) => {
  // Panning captures the pointer, so the event's target is the viewport: look at what is under the pointer.
  const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
  const host = under?.closest<HTMLElement>(".chrome span[data-url]");
  if (!host) return;
  const sc = app.st.doc.screens.find((s) => s.id === host.dataset.url);
  if (!sc) return;
  e.stopImmediatePropagation();
  urlIn(sc, host);
});

/* ── pointer input ── */
const AT = /^at-(-?\d+),(-?\d+)$/;
let spaceDown = false;
let pan: { sx: number; sy: number; x: number; y: number; click?: boolean } | null = null;
let sdrag: { id: string; si: number; sx: number; sy: number; x0: number; y0: number; x: number; y: number; moved: boolean } | null = null;
let rdrag: { id: string; ax: string; sx: number; sy: number; w0: number; h0: number; w: number; h: number; moved: boolean } | null = null;
let mdrag: { id: string; sx: number; sy: number; x0: number; y0: number; x: number; y: number; moved: boolean } | null = null;
let lastCap: { id: string; t: number } | null = null;

function atNode(el: Element): { id: string; x: number; y: number } | null {
  const st = app.st;
  let x: Element | null = el;
  while (x && x.classList.contains("nd")) {
    const f = find(st.doc, (x as HTMLElement).dataset.id ?? null);
    const t = f?.node.t.find((c) => AT.test(c));
    if (f && t) {
      const m = t.match(AT) as RegExpMatchArray;
      return { id: f.node.id, x: +(m[1] as string), y: +(m[2] as string) };
    }
    x = x.parentElement?.closest(".nd") ?? null;
  }
  return null;
}

vp.addEventListener("pointerdown", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("input,textarea")) return;
  // Clicking the canvas leaves panel inputs, so the next keys drive the editor.
  const ae = document.activeElement as HTMLElement | null;
  if (ae && ae.id !== "bIn" && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) ae.blur();
  const st = app.st;
  if (e.button === 0 && !spaceDown) {
    const rz = t.closest<HTMLElement>(".rz");
    if (rz) {
      e.preventDefault();
      commitIfOpen();
      const sc = app.st.doc.screens[+(rz.dataset.s ?? 0)] as Screen;
      rdrag = { id: sc.id, ax: rz.dataset.rz ?? "c", sx: e.clientX, sy: e.clientY, w0: sc.w, h0: sc.h, w: sc.w, h: sc.h, moved: false };
      vp.setPointerCapture(e.pointerId);
      document.body.classList.add("rzing");
      return;
    }
    const dx = t.closest<HTMLElement>("[data-delscr]");
    if (dx) {
      e.preventDefault();
      const sc = st.doc.screens[+(dx.dataset.delscr ?? 0)];
      if (sc) dispatch(dropScreen(st, sc.id));
      return;
    }
    const nd0 = !e.shiftKey ? t.closest(".nd") : null;
    const af = nd0 ? atNode(nd0) : null;
    if (af) {
      mdrag = { id: af.id, sx: e.clientX, sy: e.clientY, x0: af.x, y0: af.y, x: af.x, y: af.y, moved: false };
      vp.setPointerCapture(e.pointerId);
    }
  }
  if (e.button === 1 || spaceDown) {
    pan = { sx: e.clientX, sy: e.clientY, x: app.vp.x, y: app.vp.y };
    vp.classList.add("panning");
    vp.setPointerCapture(e.pointerId);
    e.preventDefault();
    return;
  }
  if (e.button !== 0) return;
  const cap = t.closest<HTMLElement>("figcaption[data-root]");
  if (cap) {
    e.preventDefault();
    const si = +((cap.closest(".scr") as HTMLElement).dataset.s ?? 0);
    const sc = st.doc.screens[si] as Screen;
    const id = cap.dataset.root ?? "";
    const now = performance.now();
    if (lastCap && lastCap.id === id && now - lastCap.t < 420) {
      lastCap = null;
      selectId(id);
      renameIn(sc, world.querySelector(`figcaption[data-root="${id}"] .capn`));
      return;
    }
    lastCap = { id, t: now };
    sdrag = { id: sc.id, si, sx: e.clientX, sy: e.clientY, x0: sc.x, y0: sc.y, x: sc.x, y: sc.y, moved: false };
    vp.setPointerCapture(e.pointerId);
    selectId(id);
    return;
  }
  const nd = t.closest<HTMLElement>(".nd");
  if (nd) {
    e.preventDefault();
    selectId(nd.dataset.id ?? "", e.shiftKey);
    return;
  }
  commitIfOpen();
  pan = { sx: e.clientX, sy: e.clientY, x: app.vp.x, y: app.vp.y, click: true };
  vp.classList.add("panning");
  vp.setPointerCapture(e.pointerId);
});

vp.addEventListener("pointermove", (e) => {
  const s = app.vp.s;
  if (sdrag) {
    const d = sdrag,
      dx = (e.clientX - d.sx) / s,
      dy = (e.clientY - d.sy) / s;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      lastCap = null;
      document.body.classList.add("moving");
    }
    d.x = Math.round((d.x0 + dx) / 8) * 8;
    d.y = Math.round((d.y0 + dy) / 8) * 8;
    const fig = world.querySelector<HTMLElement>(`.scr[data-s="${d.si}"]`);
    if (fig) {
      fig.style.left = d.x + "px";
      fig.style.top = d.y + "px";
    }
    placeTag();
    return;
  }
  if (rdrag) {
    const d = rdrag;
    let w = d.w0 + (e.clientX - d.sx) / s,
      h = d.h0 + (e.clientY - d.sy) / s;
    if (d.ax === "c" && e.shiftKey) {
      const k = Math.max(w / d.w0, h / d.h0);
      w = d.w0 * k;
      h = d.h0 * k;
    }
    d.w = d.ax !== "b" ? Math.round(clamp(w, 200, 3000) / 2) * 2 : d.w0;
    d.h = d.ax !== "r" ? Math.round(clamp(h, 200, 4000) / 2) * 2 : d.h0;
    d.moved = true;
    // Live preview without history: patch a copy of the state and show it.
    const screens = app.st.doc.screens.map((x) =>
      x.id === d.id ? { ...x, w: d.w, h: d.h, dev: x.dev === "canvas" ? x.dev : devFor(d.w) } : x,
    );
    app.view = { ...app.st, doc: { ...app.st.doc, screens } };
    schedRender();
    return;
  }
  if (mdrag) {
    const d = mdrag,
      dx = (e.clientX - d.sx) / s,
      dy = (e.clientY - d.sy) / s;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    if (!d.moved) {
      d.moved = true;
      if (app.st.sel !== d.id) selectId(d.id);
      document.body.classList.add("moving");
    }
    const snap = e.altKey ? 1 : 4;
    d.x = Math.round((d.x0 + dx) / snap) * snap;
    d.y = Math.round((d.y0 + dy) / snap) * snap;
    const el = document.getElementById("n-" + d.id);
    if (el) {
      el.style.left = d.x + "px";
      el.style.top = d.y + "px";
    }
    placeTag(`at-${d.x},${d.y}`);
    return;
  }
  if (pan) {
    app.vp.x = pan.x + e.clientX - pan.sx;
    app.vp.y = pan.y + e.clientY - pan.sy;
    if (Math.hypot(e.clientX - pan.sx, e.clientY - pan.sy) > 3) pan.click = false;
    applyVP();
    return;
  }
  const nd = (e.target as HTMLElement).closest<HTMLElement>(".nd");
  const id = nd ? (nd.dataset.id ?? null) : null;
  if (id !== app.hov) {
    if (app.hov) document.getElementById("n-" + app.hov)?.classList.remove("is-hov");
    app.hov = id;
    nd?.classList.add("is-hov");
  }
});

vp.addEventListener("pointerup", () => {
  if (sdrag) {
    const d = sdrag;
    sdrag = null;
    document.body.classList.remove("moving");
    if (d.moved) {
      const r = moveScreen(app.st, d.id, d.x, d.y);
      // Keep the screens' top-left at 40,40 and shift the view so nothing jumps.
      const before = r.state.doc.screens.map((x) => [x.x, x.y]);
      r.state.doc.screens = normScreens(r.state.doc.screens);
      const a = r.state.doc.screens[0],
        b = before[0];
      if (a && b) {
        app.vp.x += (b[0] as number - a.x) * app.vp.s;
        app.vp.y += (b[1] as number - a.y) * app.vp.s;
      }
      dispatch(r);
    }
    return;
  }
  if (rdrag) {
    const d = rdrag;
    rdrag = null;
    app.view = null;
    document.body.classList.remove("rzing");
    if (d.moved) {
      const r = resizeScreen(app.st, d.id, d.w, d.h);
      const sc = r.state.doc.screens.find((x) => x.id === d.id);
      dispatch(r, { quiet: true });
      if (sc) log(`${sc.name} is now ${sc.w}×${sc.h}`, "ok");
    } else render();
    return;
  }
  if (mdrag) {
    const d = mdrag;
    mdrag = null;
    document.body.classList.remove("moving");
    if (d.moved) dispatch(setAt(app.st, d.id, d.x, d.y), { quiet: true });
  }
  if (!pan) return;
  const d = pan;
  pan = null;
  vp.classList.remove("panning");
  if (d.click && (app.st.sel || app.st.multi.length)) setSel(null);
});

vp.addEventListener("dblclick", (e) => {
  const t = e.target as HTMLElement;
  const rz = t.closest<HTMLElement>(".rz-c");
  if (rz) {
    const sc = app.st.doc.screens[+(rz.dataset.s ?? 0)];
    if (sc) {
      const P = Object.values(DEVS).find((p) => p.dev === sc.dev);
      dispatch(resetScreenSize(app.st, sc.id), { quiet: true });
      if (P) log(`${sc.name} back to ${P.w}×${P.h}`, "ok");
    }
    return;
  }
  const nd = t.closest<HTMLElement>(".nd");
  if (!nd) return;
  selectId(nd.dataset.id ?? "");
  openBar("edit");
  const f = barField();
  const v = f.value,
    q = v.indexOf('"');
  if (q >= 0) {
    const q2 = v.indexOf('"', q + 1);
    f.setSelectionRange(q + 1, q2 > q ? q2 : v.length);
  }
});

vp.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (!(e.ctrlKey || e.metaKey)) {
      const root = (e.target as HTMLElement).closest?.<HTMLElement>(".dev>.nd");
      if (root && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        const can = e.deltaY > 0 ? root.scrollTop + root.clientHeight < root.scrollHeight - 1 : root.scrollTop > 0;
        if (can) {
          root.scrollTop += e.deltaY / Math.max(app.vp.s, 0.35);
          placeTag();
          return;
        }
      }
    }
    if (e.ctrlKey || e.metaKey) {
      const s = app.vp.s,
        s2 = clamp(s * Math.exp(-e.deltaY * 0.01), 0.12, 3);
      app.vp.x = e.clientX - (e.clientX - app.vp.x) * (s2 / s);
      app.vp.y = e.clientY - (e.clientY - app.vp.y) * (s2 / s);
      app.vp.s = s2;
    } else {
      app.vp.x -= e.deltaX;
      app.vp.y -= e.deltaY;
    }
    applyVP();
  },
  { passive: false },
);

/* images dropped straight onto an element */
vp.addEventListener("dragover", (e) => {
  if (!e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
  e.preventDefault();
  const nd = (e.target as HTMLElement).closest<HTMLElement>(".nd");
  const id = nd?.dataset.id ?? null;
  if (id !== app.hov) {
    if (app.hov) document.getElementById("n-" + app.hov)?.classList.remove("is-hov");
    app.hov = id;
    nd?.classList.add("is-hov");
  }
});
vp.addEventListener("drop", (e) => {
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  const nd = (e.target as HTMLElement).closest<HTMLElement>(".nd");
  void addFiles(e.dataTransfer.files, nd?.dataset.id ?? null);
});

export const setSpace = (v: boolean): void => {
  spaceDown = v;
};

addEventListener("resize", () => placeTag());

/* ── path draw-in: measure each drawn path so the dash animation covers it exactly ── */
function fixDraw(): void {
  document.querySelectorAll<SVGPathElement>(".pth.draw path").forEach((p) => {
    const svg = p.ownerSVGElement;
    const vb = svg?.viewBox.baseVal;
    if (!svg || !vb || !vb.width) return;
    const sx = svg.clientWidth / vb.width,
      sy = svg.clientHeight / vb.height;
    if (!sx || !sy) return;
    const L = p.getTotalLength();
    let sum = 0,
      prev: [number, number] | null = null;
    for (let i = 0; i <= 80; i++) {
      const q = p.getPointAtLength((L * i) / 80),
        pt: [number, number] = [q.x * sx, q.y * sy];
      if (prev) sum += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
      prev = pt;
    }
    p.style.setProperty("--len", Math.ceil(sum + 6) + "px");
  });
}
export { fixDraw };
