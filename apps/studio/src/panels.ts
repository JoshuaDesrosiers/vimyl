import {
  find,
  esc,
  walk,
  nameOf,
  iconOf,
  devIco,
  valid,
  catOf,
  twColor,
  KITS,
  PAT,
  TWC,
  PATHS,
  THEMES,
  DEVS,
  vocabFor,
  activeTheme,
  fontOf,
  themeVars,
  dropScreen,
  removeClassAt,
  setData,
  deleteData,
  parseVal,
  setTheme,
  setRoleColor,
  addRole,
  removeRole,
  setFont,
  setStyle,
  removeAsset,
  applyImage,
  applyColor,
  setNodeCss,
  setUserCss,
  defUser,
  undefUser,
  runPipeline,
  runCmd,
  targets,
} from "@vimyl/core";
import type { Theme } from "@vimyl/core";
import { $, app, cur, dispatch, log, onRender, render, toast, playIds } from "./store";
import { insertToken, shownTokens, dropTokenInBar, commitIfOpen, openBar } from "./bar";
import { renameIn, setSel, fit, zoomBy } from "./canvas";
import { GFONTS, ensureFont, previewFonts } from "./fonts";
import { addFiles } from "./images";
import { startRun } from "./player";
import { startDraw } from "./draw";

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/* ═══ layers ═══ */
const layersEl = $("#layers");
let lastLayer: { id: string; t: number } | null = null;
function renderLayers(): void {
  const st = cur();
  const path = new Set<string>();
  for (let f = find(st.doc, st.sel); f; f = f.parent ? find(st.doc, f.parent.id) : null) path.add(f.node.id);
  let h = "";
  st.doc.screens.forEach((sc, si) => {
    h += `<div class="lrow scrrow${st.sel === sc.root.id ? " on" : ""}" data-id="${sc.root.id}" style="--d:0"><span class="ms">${devIco(sc.dev)}</span><span class="ln">${esc(sc.name)}</span><span class="lm">${slug(sc.name)}</span>${`<button class="ldel" data-delscr="${si}" title="Delete ${esc(sc.name)} (dd)" aria-label="Delete ${esc(sc.name)}"><span class="ms">delete</span></button>`}</div>`;
    const w = (n: typeof sc.root, d: number): void => {
      for (const c of n.k) {
        const hid = app.hidden.has(c.id),
          cond = c.t.some((x) => /\*!?[A-Za-z_]/.test(x));
        h += `<div class="lrow${st.sel === c.id ? " on" : ""}${st.multi.includes(c.id) ? " multi" : ""}${hid ? " dimmed" : ""}" data-id="${c.id}" style="--d:${d}"><span class="ms">${iconOf(c)}</span><span class="ln">${esc(nameOf(c))}</span>${cond ? `<span class="ms eye" title="${hid ? "Hidden by data right now" : "Shown by data right now"}">${hid ? "visibility_off" : "rule"}</span>` : ""}<span class="lm">${c.k.length || ""}</span></div>`;
        if (c.k.length && (d < 2 || path.has(c.id))) w(c, d + 1);
      }
    };
    w(sc.root, 1);
  });
  layersEl.innerHTML = h;
  layersEl.querySelector(".lrow.on")?.scrollIntoView({ block: "nearest" });
}
onRender(renderLayers);
layersEl.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const x = t.closest<HTMLElement>("[data-delscr]");
  if (x) {
    const sc = app.st.doc.screens[+(x.dataset.delscr ?? 0)];
    if (sc) dispatch(dropScreen(app.st, sc.id));
    return;
  }
  const sr = t.closest<HTMLElement>(".lrow.scrrow");
  if (sr) {
    const now = performance.now(),
      id = sr.dataset.id ?? "";
    if (lastLayer && lastLayer.id === id && now - lastLayer.t < 420) {
      lastLayer = null;
      const f = find(app.st.doc, id);
      if (f) renameIn(f.screen, layersEl.querySelector(`.lrow.scrrow[data-id="${id}"] .ln`));
      return;
    }
    lastLayer = { id, t: now };
  }
  const r = t.closest<HTMLElement>(".lrow");
  if (r) {
    commitIfOpen();
    setSel(r.dataset.id ?? null);
  }
});

/* ═══ selection box ═══ */
function renderSelBox(): void {
  const st = cur();
  const box = $("#selbox");
  if (st.multi.length > 1) {
    box.innerHTML = `<div class="selname"><span class="ms">select_all</span>${st.multi.length} selected<small>i adds · !cls removes</small></div><div style="color:var(--text-3);font-size:12px">Every command now applies to all of them. Esc clears.</div>`;
    return;
  }
  const f = find(st.doc, st.sel);
  if (!f) {
    box.innerHTML = `<div class="selname"><span class="ms">ads_click</span>Nothing selected</div><div style="color:var(--text-3);font-size:12px">Click an element, or press j.</div>`;
    return;
  }
  const shown = shownTokens(f.node.t);
  const e = envFor();
  box.innerHTML = `<div class="selname"><span class="ms">${iconOf(f.node)}</span>${esc(nameOf(f.node))}<small>${f.node.k.length} inside</small></div><div class="chips">${
    shown.map((t, i) => `<span class="tchip"><span class="k-${valid(t, e) ? catOf(t) : "bad"}">${esc(t)}</span><button data-rm="${i}" title="Remove ${esc(t)}" aria-label="Remove ${esc(t)}"><span class="ms">close</span></button></span>`).join("") ||
    `<span style="color:var(--text-3);font-size:12px">No classes yet</span>`
  }</div><div class="selacts">${
    f.parent ? `<button data-add="before" title="Add before (O)"><span class="ms">vertical_align_top</span>Before</button><button data-add="sib" title="Add after, as a sibling (o)"><span class="ms">add_row_below</span>After</button>` : ""
  }<button data-add="child" title="Add inside, as the last child (Tab)"><span class="ms">subdirectory_arrow_right</span>Inside</button></div>`;
}
onRender(renderSelBox);
$("#selbox").addEventListener("pointerdown", (e) => {
  if ((e.target as HTMLElement).closest("[data-rm]")) e.preventDefault();
});
$("#selbox").addEventListener("click", (e) => {
  const add = (e.target as HTMLElement).closest<HTMLElement>("[data-add]");
  if (add) {
    commitIfOpen();
    openBar(add.dataset.add as "child" | "sib" | "before");
    return;
  }
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-rm]");
  if (!b || !app.st.sel) return;
  const i = +(b.dataset.rm ?? 0);
  if (dropTokenInBar(i)) return;
  dispatch(removeClassAt(app.st, app.st.sel, i));
});

import { env } from "@vimyl/core";
const envFor = () => env(cur());

/* ═══ classes panel ═══ */
const GICO: Record<string, string> = { Kits: "widgets", Canvas: "draw", Interaction: "touch_app", "Data & logic": "database", Patterns: "style", Content: "text_fields", Layout: "view_quilt", "Spacing & size": "straighten", Type: "title", "Color & surface": "palette", Motion: "animation", "States & variants": "toggle_on", "Tailwind colors": "format_color_fill", Yours: "person", Paths: "gesture" };
const CV: { view: "grid" | "list"; group: "type" | "az"; only: string; shut: Record<string, boolean> } = { view: "grid", group: "type", only: "", shut: {} };
try {
  Object.assign(CV, JSON.parse(localStorage.getItem("vimyl-cheat") || "{}"));
} catch {
  /* no storage */
}
const saveCV = (): void => {
  try {
    localStorage.setItem("vimyl-cheat", JSON.stringify(CV));
  } catch {
    /* no storage */
  }
};
const expand = (k: string): string => {
  const st = cur();
  if (k[0] === "@") return st.doc.user.kits[k.slice(1)] ?? KITS[k.slice(1)] ?? "";
  if (st.doc.user.pats[k]) return st.doc.user.pats[k] as string;
  const p = PAT[k];
  return p ? p.join(" ") : "";
};
const sortKey = (k: string): string => k.replace(/^[@"']/, "").toLowerCase();
function cheatItem(k: string, d: string, g: string): string {
  const x = expand(k),
    cat = catOf(k),
    tw = twColor(k.replace(/^[a-z0-9]+:/, ""), false),
    sw = tw && tw.c[0] === "#" ? `<i class="tsw" style="background:${tw.c}"></i>` : "";
  const tip = d + (x ? " — " + x : "");
  if (CV.view === "grid")
    return `<button class="ci tile" data-k="${esc(k)}" title="${esc(tip)}" style="--kc:var(--k-${cat})"><code class="k-${cat}">${sw}${esc(k)}</code><span>${esc(d)}</span>${CV.group === "az" ? `<small>${esc(g)}</small>` : ""}</button>`;
  return `<button class="ci" data-k="${esc(k)}" title="${esc(tip)}"><code class="k-${cat}">${sw}${esc(k)}</code><span>${esc(d)}${CV.group === "az" ? ` <small class="cg">${esc(g)}</small>` : ""}</span>${x ? `<em>${esc(x)}</em>` : ""}</button>`;
}
let cheatKey = "";
function renderCheat(force = false): void {
  const q = $<HTMLInputElement>("#cq").value.trim().toLowerCase();
  const vocab = vocabFor(cur());
  // Skip the rebuild when nothing that feeds the panel changed.
  const key = JSON.stringify([q, CV, vocab.map((g) => [g[0], g[1].length])]);
  if (!force && key === cheatKey) return;
  cheatKey = key;
  document.querySelectorAll<HTMLElement>("[data-cv]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cv === CV.view)));
  document.querySelectorAll<HTMLElement>("[data-cg]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cg === CV.group)));
  const hit = ([k, d]: readonly [string, string]): boolean => !q || k.toLowerCase().includes(q) || d.toLowerCase().includes(q) || expand(k).includes(q);
  const groups = vocab.map(([g, list]) => [g, list.filter(hit)] as const);
  $("#cTypes").innerHTML =
    `<button data-only="" aria-pressed="${!CV.only}">All</button>` +
    groups.map(([g, l]) => `<button data-only="${esc(g)}" aria-pressed="${CV.only === g}"${l.length ? "" : " disabled"}><span class="ms">${GICO[g] || "label"}</span>${esc(g)}<small>${l.length}</small></button>`).join("");
  const shown = groups.filter(([g, l]) => l.length && (!CV.only || CV.only === g));
  const wrap = (h: string): string => (CV.view === "grid" ? `<div class="cgrid">${h}</div>` : h);
  let html: string;
  if (CV.group === "az") {
    const all: [string, string, string][] = [];
    shown.forEach(([g, l]) => l.forEach(([k, d]) => all.push([k, d, g])));
    all.sort((a, b) => sortKey(a[0]).localeCompare(sortKey(b[0])));
    html = all.length ? `<div class="cgrp">${wrap(all.map(([k, d, g]) => cheatItem(k, d, g)).join(""))}</div>` : "";
  } else
    html = shown
      .map(([g, l]) => {
        const shut = !q && CV.shut[g];
        return `<div class="cgrp${shut ? " shut" : ""}"><h4 data-shut="${esc(g)}"><span class="ms">${GICO[g] || "label"}</span>${esc(g)}<small>${l.length}${g === "Kits" ? " · adds inside" : g === "Canvas" ? " · drag to move" : ""}</small><span class="ms chev">expand_more</span></h4>${shut ? "" : wrap(l.map(([k, d]) => cheatItem(k, d, g)).join(""))}</div>`;
      })
      .join("");
  $("#cheat").className = "cscroll cv-" + CV.view;
  $("#cheat").innerHTML = html || `<p style="padding:12px;color:var(--text-3)">No classes match “${esc(q)}”.</p>`;
}
onRender(() => renderCheat());
($("#cq").closest("label") as HTMLElement).parentElement?.querySelector(".cbar")?.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const v = t.closest<HTMLElement>("[data-cv]"),
    g = t.closest<HTMLElement>("[data-cg]");
  if (v) CV.view = v.dataset.cv as "grid" | "list";
  if (g) CV.group = g.dataset.cg as "type" | "az";
  if (v || g) {
    saveCV();
    renderCheat(true);
  }
});
$("#cTypes").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-only]");
  if (!b) return;
  CV.only = CV.only === b.dataset.only ? "" : (b.dataset.only ?? "");
  saveCV();
  renderCheat(true);
  $("#cheat").scrollTop = 0;
});
$("#cheat").addEventListener("pointerdown", (e) => {
  if ((e.target as HTMLElement).closest(".ci")) e.preventDefault();
});
$("#cheat").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const h = t.closest<HTMLElement>("[data-shut]");
  if (h) {
    const g = h.dataset.shut ?? "";
    CV.shut[g] = !CV.shut[g];
    saveCV();
    renderCheat(true);
    return;
  }
  const b = t.closest<HTMLElement>(".ci");
  if (b) insertToken(b.dataset.k ?? "");
});
$("#cq").addEventListener("input", () => renderCheat());
$("#cq").addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("#cq").blur();
});

/* ═══ tabs ═══ */
document.querySelector(".ptabs")?.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  if (!b) return;
  app.tab = b.dataset.tab as typeof app.tab;
  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  for (const [t, p] of [["classes", "#paneClasses"], ["style", "#paneStyle"], ["data", "#paneData"], ["raw", "#paneRaw"]] as const) $(p).hidden = app.tab !== t;
  if (app.tab === "style") renderStyle(true);
  if (app.tab === "raw") renderRaw(true);
});

/* ═══ style panel ═══ */
const ROLES: [string, string][] = [["sur", "Surface"], ["card", "Card"], ["ink", "Ink"], ["mute", "Muted"], ["line", "Line"], ["pri", "Primary"], ["onpri", "On primary"], ["acc", "Accent"], ["onacc", "On accent"]];
const BASE_ROLES = new Set(ROLES.map((r) => r[0]));
let openFont: "disp" | "body" | "btn" | null = null;
let twMode: "bg" | "fg" | "b" = "bg";

function fontList(q: string): string {
  q = q.toLowerCase();
  const curF = openFont ? fontOf(activeTheme(cur().doc), openFont) : "";
  const l = GFONTS.filter((f) => f.toLowerCase().includes(q));
  return l.map((f) => `<button data-pickfont="${esc(f)}" aria-pressed="${f === curF}" style="font-family:'${f}',var(--font)">${esc(f)}</button>`).join("") + (q && !l.some((f) => f.toLowerCase() === q) ? `<p class="hint">Press Enter to load “${esc(q)}” from Google Fonts.</p>` : "");
}
const prevVars = (): string => themeVars({ ...cur().doc, dark: cur().doc.dark, lofi: false } as never, cur().doc.dark, false).vars;

function twPalette(): string {
  return `<section class="ssec"><h4>Tailwind colors <small>click to apply</small></h4>
  <div class="seg twseg" role="group" aria-label="Apply as">${([["bg", "Fill"], ["fg", "Text"], ["b", "Border"]] as const).map(([k, l]) => `<button data-twm="${k}" aria-pressed="${twMode === k}">${l}</button>`).join("")}</div>
  <div class="twgrid">${Object.entries(TWC).map(([n, sh]) => `<div class="twrow"><span>${n}</span>${Object.entries(sh).map(([s, h]) => `<button data-tw="${n}-${s}" style="background:${h}" title="${twMode}-${n}-${s} · ${h}" aria-label="${n} ${s}"></button>`).join("")}</div>`).join("")}</div>
  <p class="hint">Type them too: <code>bg-rose-500</code>, <code>text-slate-600</code>, <code>border-zinc-200</code>, <code>bg-sky-500/20</code>. In lo-fi they turn gray.</p></section>`;
}
function pathsSection(): string {
  const st = cur();
  const all: [string, { d: string; vb: string }, boolean][] = [
    ...Object.keys(PATHS).map((k) => [k, { d: PATHS[k] as string, vb: "0 0 100 100" }, false] as [string, { d: string; vb: string }, boolean]),
    ...Object.entries(st.doc.paths).map(([k, v]) => [k, v, true] as [string, { d: string; vb: string }, boolean]),
  ];
  return `<section class="ssec"><h4>Paths <small>strokes you can type</small></h4><div class="pgrid">${all.map(([k, v, mine]) => `<button class="pth-tile${mine ? " mine" : ""}" data-pth="${esc(k)}" title="path-${esc(k)}"><svg viewBox="${v.vb}" preserveAspectRatio="xMidYMid meet"><path d="${esc(v.d)}" vector-effect="non-scaling-stroke"/></svg><code>${esc(k)}</code></button>`).join("")}</div>
  <div class="srow" style="margin-top:8px"><button class="mini" id="pDraw">Draw a path</button><span class="hint" style="margin:0">or <kbd>g</kbd><kbd>d</kbd>, or <code>:draw name</code></span></div>
  <p class="hint">Click a path to put it on the selection. Color it with <code>fg-</code> or <code>stroke-</code>, set width with <code>sw-4</code>, fill with <code>fill-</code>, and add <code>draw</code> to animate it in.</p></section>`;
}

let styleKey = "";
export function renderStyle(force = false): void {
  const el = $("#styleBody");
  if ($("#paneStyle").hidden || (!force && el.contains(document.activeElement))) return;
  const st = cur();
  const doc = st.doc;
  const key = JSON.stringify([doc.theme, doc.brand?.[doc.theme], doc.style, Object.keys(doc.assets ?? {}), Object.keys(doc.paths), st.sel, doc.dark, openFont, twMode]);
  if (!force && key === styleKey) return;
  styleKey = key;
  const T = activeTheme(doc) as Theme;
  const sel = find(doc, st.sel);
  const roles = Object.keys(T.light).map((r) => [r, (ROLES.find((x) => x[0] === r) ?? [r, r])[1]] as [string, string]);
  const assets = doc.assets ?? {};
  const allThemes = Object.entries(THEMES).map(([k, t]) => [k, (doc.brand?.[k] ?? t) as Theme] as const);
  const L = T.light as unknown as Record<string, string>,
    D = T.dark as unknown as Record<string, string>;
  el.innerHTML = `
  <section class="ssec"><h4>Brand</h4><div class="presets">${allThemes
    .map(([k, t]) => {
      const m = (t.mode || "light") as "light" | "dark";
      return `<button class="preset" data-preset="${k}" aria-pressed="${k === doc.theme}"><i style="--a:${t[m].pri};--b:${t[m].acc};--c:${t[m].sur}"></i><span style="font-family:'${fontOf(t, "disp")}',var(--font)">${esc(t.name)}</span>${t.mode ? `<small class="pmode ms" title="Opens in ${t.mode}">${t.mode === "dark" ? "dark_mode" : "light_mode"}</small>` : ""}</button>`;
    })
    .join("")}</div></section>
  <section class="ssec"><h4>Colors <small>light · dark</small></h4>${roles
    .map(([r, l]) => `<div class="prow"><label class="sw" style="--c:${L[r]}"><input type="color" data-m="light" data-r="${r}" value="${L[r]}" aria-label="${esc(l)}, light"></label><label class="sw" style="--c:${D[r]}"><input type="color" data-m="dark" data-r="${r}" value="${D[r]}" aria-label="${esc(l)}, dark"></label><span class="rn">${esc(l)} <code>${r}</code></span>${BASE_ROLES.has(r) ? "" : `<button class="ib sm" data-delrole="${r}" title="Remove ${r}"><span class="ms">close</span></button>`}</div>`)
    .join("")}
    <div class="addrow"><input id="newRole" placeholder="New color name, like leaf" maxlength="12" autocomplete="off" spellcheck="false" aria-label="New color name"><label class="sw" style="--c:#7C5CFF"><input type="color" id="newRoleC" value="#7C5CFF" aria-label="New color"></label><button class="mini" id="addRole">Add</button></div>
    <p class="hint">Every color works as <code>bg-name</code>, <code>fg-name</code> and <code>b-name</code>.</p></section>
  <section class="ssec"><h4>Fonts <small>Google Fonts</small></h4>${(
    [["disp", "Headings", "f-disp · lih"], ["body", "Paragraphs", "f-body · lip"], ["btn", "Buttons", "f-btn · btn, chip"]] as const
  )
    .map(([k, l, h]) => `<div class="frow"><span>${l}<small>${h}</small></span><button class="fbtn" data-font="${k}" aria-expanded="${openFont === k}" style="font-family:'${fontOf(T, k)}',var(--font)">${esc(fontOf(T, k))}<span class="ms">unfold_more</span></button></div>${openFont === k ? `<div class="fpick"><input id="fq" placeholder="Search, or type any Google Font" autocomplete="off" spellcheck="false" aria-label="Search fonts"><div class="flist" id="flist">${fontList("")}</div></div>` : ""}`)
    .join("")}</section>
  <section class="ssec"><h4>Corners</h4>
    <div class="srow"><span>Roundness</span><input type="range" min="0" max="2" step=".25" data-sty="round" value="${doc.style.round}" aria-label="Roundness"><output>${doc.style.round}×</output></div>
    <div class="srow"><span>Buttons</span><div class="seg">${(["square", "rounded", "pill"] as const).map((b) => `<button data-btnshape="${b}" aria-pressed="${doc.style.btn === b}">${b[0]?.toUpperCase() + b.slice(1)}</button>`).join("")}</div></div>
    <div class="srow"><span>Cards</span><input type="range" min="0" max="36" step="1" data-sty="card" value="${doc.style.card}" aria-label="Card corners"><output>${doc.style.card}px</output></div>
    <div class="srow"><span>Inputs</span><input type="range" min="0" max="28" step="1" data-sty="field" value="${doc.style.field}" aria-label="Input corners"><output>${doc.style.field}px</output></div>
    <div class="cprev" id="cprev" style="${prevVars()}"><div class="pv-card"><span class="pv-h">${esc(fontOf(T, "disp"))}</span><span class="pv-p">Paragraph text in ${esc(fontOf(T, "body"))}</span><span class="pv-field"><span class="ms">search</span>Search</span><span class="pv-btn">Button</span></div></div></section>
  <section class="ssec"><h4>Images <small>${Object.keys(assets).length}</small></h4>
    <div class="drop" id="imgDrop"><span class="ms">add_photo_alternate</span><span>Drop images here or straight onto any element</span><button class="mini" id="imgPick">Upload</button></div>
    ${Object.keys(assets).length ? `<div class="igrid">${Object.entries(assets).map(([k, u]) => `<div class="ithumb"><button data-useimg="${k}" title="Put on the selected element"><img src="${u}" alt="${esc(k)}"></button><code>src-${esc(k)}</code><button class="ib sm" data-delimg="${k}" title="Remove ${esc(k)}"><span class="ms">close</span></button></div>`).join("")}</div>` : ""}
    <p class="hint">${sel ? `Click an image to put it on <b>${esc(nameOf(sel.node))}</b>, or type <code>src-name</code>.` : "Select an element, then click an image to use it."} Web images work too: <code>src-"https://…"</code></p></section>${twPalette()}${pathsSection()}`;
  for (const k of ["disp", "body", "btn"] as const) ensureFont(fontOf(T, k));
  if (openFont) {
    $<HTMLInputElement>("#fq")?.focus();
    previewFonts();
  }
}
onRender(() => renderStyle());

function pickFont(name: string): void {
  const nm = name.trim().replace(/\b\w/g, (c) => c.toUpperCase());
  if (!nm || !openFont) return;
  const slot = openFont;
  ensureFont(nm);
  openFont = null;
  dispatch(setFont(app.st, slot, nm), { quiet: true });
  log(`${{ disp: "headings", body: "paragraphs", btn: "buttons" }[slot]} → ${nm}`, "ok");
  renderStyle(true);
}
const ids = (): string[] => (app.st.multi.length ? [...app.st.multi] : app.st.sel ? [app.st.sel] : []);
const sb = $("#styleBody");
sb.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const b = t.closest<HTMLElement>("button");
  if (!b) return;
  const d = b.dataset;
  if (d.preset) {
    openFont = null;
    dispatch(setTheme(app.st, d.preset));
    renderStyle(true);
    return;
  }
  if (d.delrole) {
    dispatch(removeRole(app.st, d.delrole));
    renderStyle(true);
    return;
  }
  if (b.id === "addRole") {
    const nm = $<HTMLInputElement>("#newRole").value.trim().toLowerCase(),
      c = $<HTMLInputElement>("#newRoleC").value.toUpperCase();
    if (!/^[a-z]{2,12}$/.test(nm)) return toast("Use 2–12 lowercase letters");
    if (!dispatch(addRole(app.st, nm, c))) toast(`${nm} already exists`);
    renderStyle(true);
    return;
  }
  if (d.font) {
    openFont = openFont === d.font ? null : (d.font as typeof openFont);
    renderStyle(true);
    return;
  }
  if (d.pickfont) return pickFont(d.pickfont);
  if (d.btnshape) {
    dispatch(setStyle(app.st, { btn: d.btnshape as "square" | "rounded" | "pill" }));
    renderStyle(true);
    return;
  }
  if (b.id === "imgPick") return $("#imgFile").click();
  if (d.useimg) {
    const T = ids();
    if (!T.length) return toast("Select an element first");
    dispatch(applyImage(app.st, T, d.useimg));
    renderStyle(true);
    return;
  }
  if (d.delimg) {
    dispatch(removeAsset(app.st, d.delimg));
    renderStyle(true);
    return;
  }
  if (d.twm) {
    twMode = d.twm as typeof twMode;
    renderStyle(true);
    return;
  }
  if (d.tw) {
    const T = ids();
    if (!T.length) return toast("Select something first");
    const k = e.shiftKey ? "fg" : e.altKey ? "b" : twMode;
    dispatch(applyColor(app.st, T, k + "-" + d.tw));
    return;
  }
  if (d.pth) {
    if (!targets(app.st).length) return toast("Select something first");
    dispatch(runPipeline(app.st, "add path-" + d.pth));
    return;
  }
  if (b.id === "pDraw") startDraw("");
});
let colorT = 0;
sb.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.r) {
    (t.parentNode as HTMLElement).style.setProperty("--c", t.value);
    clearTimeout(colorT);
    const m = t.dataset.m as "light" | "dark",
      r = t.dataset.r,
      v = t.value.toUpperCase();
    colorT = window.setTimeout(() => dispatch(setRoleColor(app.st, m, r, v), { quiet: true }), 30);
    return;
  }
  if (t.id === "newRoleC") return void (t.parentNode as HTMLElement).style.setProperty("--c", t.value);
  if (t.id === "fq") return void ($("#flist").innerHTML = fontList(t.value));
  if (t.dataset.sty) {
    const k = t.dataset.sty as "round" | "card" | "field";
    (t.nextElementSibling as HTMLElement).textContent = k === "round" ? t.value + "×" : t.value + "px";
    dispatch(setStyle(app.st, { [k]: +t.value }), { quiet: true });
    $("#cprev").style.cssText = prevVars();
  }
});
sb.addEventListener("keydown", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "fq") {
    if (e.key === "Enter") {
      const v = t.value.trim(),
        lv = v.toLowerCase(),
        exact = GFONTS.find((f) => f.toLowerCase() === lv),
        some = GFONTS.filter((f) => f.toLowerCase().includes(lv));
      pickFont(exact || (some.length === 1 ? (some[0] as string) : v));
    } else if (e.key === "Escape") {
      openFont = null;
      renderStyle(true);
    }
  }
  if (t.id === "newRole" && e.key === "Enter") $("#addRole").click();
});
sb.addEventListener("dragover", (e) => {
  const z = (e.target as HTMLElement).closest("#imgDrop");
  if (z) {
    e.preventDefault();
    z.classList.add("over");
  }
});
sb.addEventListener("dragleave", (e) => (e.target as HTMLElement).closest("#imgDrop")?.classList.remove("over"));
sb.addEventListener("drop", (e) => {
  if (!(e.target as HTMLElement).closest("#imgDrop") || !e.dataTransfer) return;
  e.preventDefault();
  void addFiles(e.dataTransfer.files, null);
});
$<HTMLInputElement>("#imgFile").addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.files) void addFiles(t.files, null);
  t.value = "";
});

/* ═══ data panel ═══ */
function renderData(): void {
  const el = $("#dataList");
  const ae = document.activeElement;
  if (ae && ae.tagName === "INPUT" && el.contains(ae)) return;
  el.innerHTML = Object.entries(cur().doc.data)
    .map(([k, v]) => {
      const t = typeof v;
      const ctl = t === "boolean" ? `<button class="tog" data-dk="${k}" aria-pressed="${v}" aria-label="${k}"></button>` : `<input type="${t === "number" ? "number" : "text"}" data-dk="${k}" value="${esc(String(v))}" aria-label="${k}">`;
      return `<div class="drow"><div><code>${esc(k)}</code><small>${t === "boolean" ? "true / false" : t}</small></div>${ctl}<button class="ib" data-ddel="${k}" title="Remove ${k}" style="width:26px;height:26px"><span class="ms" style="font-size:16px">close</span></button></div>`;
    })
    .join("");
}
onRender(renderData);
$("#dataList").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const tog = t.closest<HTMLElement>(".tog");
  if (tog) {
    const k = tog.dataset.dk ?? "";
    dispatch(setData(app.st, k, !app.st.doc.data[k]));
    return;
  }
  const d = t.closest<HTMLElement>("[data-ddel]");
  if (d) dispatch(deleteData(app.st, d.dataset.ddel ?? ""));
});
$("#dataList").addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (!t.dataset.dk) return;
  t.blur();
  dispatch(setData(app.st, t.dataset.dk, t.type === "number" ? +t.value : t.value));
});
$<HTMLInputElement>("#dNew").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const t = e.target as HTMLInputElement;
  const m = t.value.match(/^\s*([A-Za-z_]\w*)\s*=?\s*(.*)$/);
  if (!m) return toast("Write it like CART = 2");
  t.value = "";
  dispatch(setData(app.st, m[1] as string, m[2] === "" ? false : parseVal(m[2] as string)));
});

/* ═══ raw panel ═══ */
const prettyCSS = (l: string): string => l.replace(/\{/, "{\n  ").replace(/;(?=.)/g, ";\n  ").replace(/\}$/, "\n}");
/** The generated rules, without the #world scope the canvas adds. */
const genLines = (): string[] => ($("#gen").textContent ?? "").replace(/#world #n-/g, "#n-").split("\n").filter(Boolean);
function selRules(id: string): string[] {
  const re = new RegExp("^#n-" + id + "(?![\\w-])");
  return genLines().filter((l) => re.test(l));
}
function refreshRawGen(): void {
  const st = cur();
  const f = find(st.doc, st.sel),
    s = document.getElementById("rawSel");
  if (s && f) {
    const r = selRules(f.node.id);
    s.textContent = r.length ? r.map(prettyCSS).join("\n") : "/* no styles yet */";
  }
  const a = document.getElementById("rawAll");
  if (a && (a.closest("details") as HTMLDetailsElement).open) a.textContent = genLines().map(prettyCSS).join("\n");
  const c = document.getElementById("rawCount");
  if (c) c.textContent = String(genLines().length);
}
let rawKey = "";
export function renderRaw(force = false): void {
  const el = $("#rawBody");
  if ($("#paneRaw").hidden) return;
  const ae = document.activeElement;
  if (!force && ae && el.contains(ae) && /TEXTAREA|INPUT/.test(ae.tagName)) return refreshRawGen();
  const st = cur();
  const f = find(st.doc, st.sel);
  const U = st.doc.user;
  const key = JSON.stringify([U, f?.node.id, f?.node.css]);
  if (!force && key === rawKey) return refreshRawGen();
  rawKey = key;
  const openAll = (document.getElementById("rawAll")?.closest("details") as HTMLDetailsElement | null)?.open ?? false;
  const rows = [
    ...Object.entries(U.pats).map(([k, v]) => `<div class="urow"><code class="k-pat">${esc(k)}</code><input data-upat="${esc(k)}" value="${esc(v)}" spellcheck="false" aria-label="${esc(k)} classes"><button class="ib sm" data-udel="${esc(k)}" title="Remove ${esc(k)}"><span class="ms">close</span></button></div>`),
    ...Object.entries(U.kits).map(([k, v]) => `<div class="urow"><code class="k-kit">@${esc(k)}</code><input data-ukit="${esc(k)}" value="${esc(v)}" spellcheck="false" aria-label="@${esc(k)} tree"><button class="ib sm" data-udel="${esc(k)}" title="Remove @${esc(k)}"><span class="ms">close</span></button></div>`),
  ].join("");
  el.innerHTML = `<section class="ssec"><h4>Class maker</h4>
  <div class="ukeys"><span><kbd>gm</kbd>make a class from the selection</span><span><kbd>gK</kbd>save the selection as a kit</span><span><kbd>:def</kbd>name classes…</span><span><kbd>:undef</kbd>name</span></div>
  <div class="ulist">${rows || `<p class="hint">Nothing yet. Select a styled element and press <kbd>g</kbd><kbd>m</kbd>, or type below.</p>`}</div>
  <div class="uadd"><input id="uNew" placeholder="hero-card = col gap-4 p-6 r-card" spellcheck="false" autocomplete="off" aria-label="New class"></div>
  <p class="hint">Start with <code>@</code> to make a kit: <code>@promo = banner + @cards</code></p></section>
  <section class="ssec"><h4>This element <small>${f ? esc(nameOf(f.node)) : "nothing selected"}</small></h4>
  ${f ? `<pre class="rawgen" id="rawSel"></pre><label class="rlab" for="rawEl">Extra CSS <small>nesting works, like &amp;:hover{…}</small></label><textarea id="rawEl" spellcheck="false" placeholder="letter-spacing:-0.02em;&#10;&amp;:hover{ color:var(--c-acc) }">${esc(f.node.css || "")}</textarea>` : `<p class="hint">Select an element to see the CSS its classes make.</p>`}</section>
  <section class="ssec"><h4>Your CSS <small>every .class becomes a class you can type</small></h4>
  <textarea id="rawCss" class="tall" spellcheck="false" placeholder=".tilt{ rotate:-2deg }&#10;.glow{ box-shadow:0 0 40px var(--c-pri) }">${esc(U.css)}</textarea>
  <p class="hint">Colors are <code>var(--c-pri)</code>, <code>var(--c-ink)</code>, <code>var(--c-acc)</code>…, fonts <code>var(--f-disp)</code> and <code>var(--f-body)</code>. Your rules win over built-in classes.</p></section>
  <section class="ssec"><h4>Everything <small><span id="rawCount"></span> rules</small><button class="mini" id="rawCopy" style="margin-left:auto">Copy all</button></h4>
  <details${openAll ? " open" : ""}><summary>Show the generated CSS</summary><pre class="rawgen tall" id="rawAll"></pre></details></section>`;
  refreshRawGen();
}
onRender(() => renderRaw());
let rawT = 0;
const rb = $("#rawBody");
rb.addEventListener("input", (e) => {
  const t = e.target as HTMLTextAreaElement;
  clearTimeout(rawT);
  if (t.id === "rawEl") {
    const id = app.st.sel;
    rawT = window.setTimeout(() => {
      if (id) dispatch(setNodeCss(app.st, id, t.value.trim()), { quiet: true });
    }, 200);
  } else if (t.id === "rawCss") rawT = window.setTimeout(() => dispatch(setUserCss(app.st, t.value), { quiet: true }), 250);
});
rb.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.upat) dispatch(defUser(app.st, t.dataset.upat, t.value, false));
  if (t.dataset.ukit) dispatch(defUser(app.st, t.dataset.ukit, t.value, true));
});
rb.addEventListener("keydown", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id !== "uNew" || e.key !== "Enter") return;
  e.preventDefault();
  const m = t.value.match(/^\s*(@?)([a-z][a-z0-9-]*)\s*=?\s*(.+)$/);
  if (!m) return log("write it like hero-card = col gap-4 p-6", "err");
  if (dispatch(defUser(app.st, m[2] as string, m[3] as string, !!m[1]))) {
    t.value = "";
    renderRaw(true);
  }
});
rb.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const d = t.closest<HTMLElement>("[data-udel]");
  if (d) {
    dispatch(undefUser(app.st, d.dataset.udel ?? ""));
    renderRaw(true);
    return;
  }
  if (t.closest("#rawCopy")) {
    const txt = genLines().map(prettyCSS).join("\n") + "\n\n/* your CSS */\n" + app.st.doc.user.css;
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject(new Error("no clipboard"))).then(
      () => toast("Copied all the CSS"),
      () => toast("Couldn't copy here"),
    );
  }
});
rb.addEventListener("toggle", (e) => {
  if ((e.target as HTMLElement).tagName === "DETAILS") refreshRawGen();
}, true);

/* ═══ toolbar ═══ */
function renderToolbar(): void {
  const st = cur();
  document.querySelectorAll<HTMLElement>("[data-fid]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.fid === "lo") === st.doc.lofi)));
  document.querySelectorAll<HTMLElement>("[data-st]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.st === st.state)));
  document.querySelectorAll<HTMLElement>("[data-bm]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.bm === "dark") === st.doc.dark)));
  const n = st.doc.screens.length;
  $("#fileSub").textContent = n ? `${st.doc.screens[0]?.name ?? ""} · ${n} screen${n > 1 ? "s" : ""}` : "No screens";
}
onRender(renderToolbar);
document.querySelectorAll<HTMLElement>("[data-fid]").forEach((b) => b.addEventListener("click", () => dispatch(runCmd(app.st, b.dataset.fid === "lo" ? "lo" : "hi"), { quiet: true })));
document.querySelectorAll<HTMLElement>("[data-st]").forEach((b) => b.addEventListener("click", () => {
  app.st = { ...app.st, state: b.dataset.st as typeof app.st.state };
  render();
}));
document.querySelectorAll<HTMLElement>("[data-bm]").forEach((b) => b.addEventListener("click", () => dispatch(runCmd(app.st, b.dataset.bm === "dark" ? "dark" : "light"), { quiet: true })));
document.querySelectorAll<HTMLElement>("[data-zoom]").forEach((b) => b.addEventListener("click", () => {
  const z = b.dataset.zoom;
  if (z === "fit") fit();
  else zoomBy(z === "in" ? 1.25 : 0.8);
}));
$("#playBtn").addEventListener("click", () => {
  playIds(null, 2600);
  render();
});
$("#runBtn").addEventListener("click", () => startRun(null));
$("#themeBtn").addEventListener("click", () => {
  const r = document.documentElement;
  const dark = r.dataset.theme ? r.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  r.dataset.theme = dark ? "light" : "dark";
});

/* ═══ add-screen popover ═══ */
const addPop = $("#addPop"),
  addBtn = $("#addScr");
$("#addList").innerHTML = Object.entries(DEVS).map(([k, d]) => `<button data-newdev="${k}"><span class="ms">${d.ico}</span>${d.label}<small>${d.w}×${d.h}</small></button>`).join("");
function toggleAdd(open?: boolean): void {
  const o = open ?? addPop.hidden;
  addPop.hidden = !o;
  addBtn.setAttribute("aria-expanded", String(o));
  if (o) {
    const r = addBtn.getBoundingClientRect();
    addPop.style.left = Math.max(12, r.left - 6) + "px";
    addPop.style.top = r.bottom + 10 + "px";
  }
}
addBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleAdd();
});
addPop.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-newdev]");
  if (!b) return;
  toggleAdd(false);
  commitIfOpen();
  dispatch(runPipeline(app.st, "new " + b.dataset.newdev));
});
document.addEventListener("pointerdown", (e) => {
  if (!addPop.hidden && !addPop.contains(e.target as Node) && !addBtn.contains(e.target as Node)) toggleAdd(false);
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !addPop.hidden) toggleAdd(false);
}, true);

/* ═══ resizable columns ═══ */
document.querySelectorAll<HTMLElement>(".rsz").forEach((h) =>
  h.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    h.setPointerCapture(e.pointerId);
    h.classList.add("on");
    const k = h.dataset.rsz as "lw" | "rw",
      sx = e.clientX,
      w0 = app[k];
    const mv = (ev: PointerEvent): void => {
      app[k] = Math.min(520, Math.max(200, w0 + (k === "lw" ? 1 : -1) * (ev.clientX - sx)));
      document.documentElement.style.setProperty("--" + k, app[k] + "px");
    };
    const up = (): void => {
      h.classList.remove("on");
      h.removeEventListener("pointermove", mv);
      h.removeEventListener("pointerup", up);
    };
    h.addEventListener("pointermove", mv);
    h.addEventListener("pointerup", up);
  }),
);

export { walk };
