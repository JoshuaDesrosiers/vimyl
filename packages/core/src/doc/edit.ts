import { has } from "../lang/num";
import { twColor } from "../lang/colors";
import { DEVS, PATHS, ROLE, THEMES, TWPROP } from "../lang/tables";
import type { Theme } from "../lang/tables";
import type { Data } from "../types";
import { pushUndo } from "./history";
import type { DocStyle, EditorState, Found, Screen, Step } from "./model";
import { activeTheme, commitIds, draft, failStep, find, idsOf, logOk, okStep } from "./model";
import { pathFromPoints } from "./paths";
import type { Pt } from "./paths";
import { devKey } from "./screens";
import { env } from "./user";

const HEX = /^#[0-9a-fA-F]{6}$/;
const AT = /^at--?\d+,-?\d+$/;
const DATAKEY = /^[A-Za-z_]\w*$/;

/** Copies a theme into `brand` the first time it is edited. Returns the copy. */
function own(s: EditorState, key: string): Theme {
  const have = s.doc.brand[key];
  if (have) return have;
  const base = THEMES[key] ?? (THEMES["fern"] as Theme);
  const copy = structuredClone(base) as Theme;
  s.doc.brand[key] = copy;
  return copy;
}

/** Copies every built-in theme into `brand`, so a role change reaches all of them. */
function ownAll(s: EditorState): Theme[] {
  return Object.keys(THEMES).map((k) => own(s, k));
}

/** Runs `fn` on a working copy after saving an undo entry. `fn` returns the log text. */
function change(state: EditorState, fn: (s: EditorState) => string): Step {
  const s = draft(state);
  pushUndo(s);
  return okStep(s, [logOk(fn(s))]);
}

/** `:theme`: switches theme. A theme with a `mode` also sets light or dark, as the reference `useTheme` does. */
export function setTheme(state: EditorState, key: string): Step {
  if (!has(THEMES, key)) return failStep(state, "themes: " + Object.keys(THEMES).join(", "));
  return change(state, (s) => {
    s.doc.theme = key;
    const mode = activeTheme(s.doc).mode;
    if (mode) s.doc.dark = mode === "dark";
    return `theme ${key}`;
  });
}

/** Sets one role color (`#RRGGBB`) in the active theme's light or dark palette. */
export function setRoleColor(state: EditorState, mode: "light" | "dark", role: string, hex: string): Step {
  if (!HEX.test(hex)) return failStep(state, "colors look like #1A7F5A");
  if (!has(activeTheme(state.doc)[mode], role)) return failStep(state, `no color called ${role}`);
  return change(state, (s) => {
    (own(s, s.doc.theme)[mode] as unknown as Record<string, string>)[role] = hex.toUpperCase();
    return `${role} ${hex.toUpperCase()}`;
  });
}

/** Adds a color role (2 to 12 lowercase letters, not already used) to every theme, light and dark. */
export function addRole(state: EditorState, name: string, hex: string): Step {
  const nm = name.trim().toLowerCase();
  if (!/^[a-z]{2,12}$/.test(nm)) return failStep(state, "use 2 to 12 lowercase letters");
  if (!HEX.test(hex)) return failStep(state, "colors look like #1A7F5A");
  if (has(activeTheme(state.doc).light, nm) || ROLE.has(nm)) return failStep(state, `${nm} already exists`);
  return change(state, (s) => {
    for (const t of ownAll(s)) {
      const c = hex.toUpperCase();
      (t.light as unknown as Record<string, string>)[nm] = c;
      (t.dark as unknown as Record<string, string>)[nm] = c;
    }
    return `new color ${nm}, try bg-${nm}`;
  });
}

/** Removes a color role you added. The built-in roles stay. */
export function removeRole(state: EditorState, name: string): Step {
  if (ROLE.has(name)) return failStep(state, `${name} is a base color`);
  if (!has(activeTheme(state.doc).light, name)) return failStep(state, `no color called ${name}`);
  return change(state, (s) => {
    for (const t of ownAll(s)) {
      delete (t.light as unknown as Record<string, string>)[name];
      delete (t.dark as unknown as Record<string, string>)[name];
    }
    return `removed color ${name}`;
  });
}

/** Sets the heading (`disp`), paragraph (`body`) or button (`btn`) font of the active theme. The name is title-cased. */
export function setFont(state: EditorState, slot: "disp" | "body" | "btn", family: string): Step {
  const nm = family.trim().replace(/\b\w/g, (c) => c.toUpperCase());
  if (!nm) return failStep(state, "give a font name");
  if (slot !== "disp" && slot !== "body" && slot !== "btn") return failStep(state, "fonts are disp, body or btn");
  return change(state, (s) => {
    own(s, s.doc.theme)[slot] = nm;
    return `${{ disp: "headings", body: "paragraphs", btn: "buttons" }[slot]}  ${nm}`;
  });
}

/** Changes the corner style: `round`, `btn`, `card`, `field`. */
export function setStyle(state: EditorState, part: Partial<DocStyle>): Step {
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
  if (part.round !== undefined && !num(part.round)) return failStep(state, "round is a number");
  if (part.card !== undefined && !num(part.card)) return failStep(state, "card is a number of px");
  if (part.field !== undefined && !num(part.field)) return failStep(state, "field is a number of px");
  if (part.btn !== undefined && !["square", "rounded", "pill"].includes(part.btn)) return failStep(state, "buttons are square, rounded or pill");
  return change(state, (s) => {
    s.doc.style = { ...s.doc.style, ...part };
    return "corners updated";
  });
}

/** A free asset name from `base`: lowercase letters and digits, with a number added when taken. */
export function uniqueName(assets: Readonly<Record<string, string>>, base: string): string {
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const n = slug.replace(/-/g, "") || "image";
  let k = n;
  let i = 2;
  while (has(assets, k)) k = n + i++;
  return k;
}

/** Adds an image (a data URL) under a unique name. The step carries the name it was saved as; it is "" on failure. */
export function addAsset(state: EditorState, baseName: string, url: string): Step & { name: string } {
  if (!url.startsWith("data:image/")) return { ...failStep(state, "that isn't an image"), name: "" };
  const name = uniqueName(state.doc.assets, baseName);
  const step = change(state, (s) => {
    s.doc.assets[name] = url;
    return `image ${name} added, use src-${name}`;
  });
  return { ...step, name };
}

/** Removes an image. */
export function removeAsset(state: EditorState, name: string): Step {
  if (!has(state.doc.assets, name)) return failStep(state, `no image called ${name}`);
  return change(state, (s) => {
    delete s.doc.assets[name];
    return `removed image ${name}`;
  });
}

const foundAll = (s: EditorState, ids: readonly string[]): Found[] =>
  ids.map((id) => find(s.doc, id)).filter((f): f is Found => f !== null);

/** Puts `src-name` on each element, replacing any `src-` class. */
export function applyImage(state: EditorState, ids: readonly string[], name: string): Step {
  if (!foundAll(state, ids).length) return failStep(state, "select an element first");
  if (!has(state.doc.assets, name)) return failStep(state, `no image called ${name}`);
  const s = draft(state);
  pushUndo(s);
  const T = foundAll(s, ids);
  for (const f of T) f.node.t = [...f.node.t.filter((t) => !/^src-/.test(t)), "src-" + name];
  return okStep(s, [logOk(`src-${name} on ${T.length} element${T.length > 1 ? "s" : ""}`)]);
}

/**
 * Puts a color token such as `bg-rose-500` on each element, first removing classes that set the same CSS property
 * (Tailwind colors and role colors; variant classes such as `dark:bg-card` stay).
 */
export function applyColor(state: EditorState, ids: readonly string[], token: string): Step {
  if (!foundAll(state, ids).length) return failStep(state, "select something first");
  const pre = token.split("-")[0] as string;
  const roles = env(state).roles ?? ROLE;
  const same = (t: string): boolean => {
    const b = t.replace(/^[a-z0-9]+:/, "");
    if (b !== t) return false;
    const tw = twColor(b, false);
    if (tw && TWPROP[pre] === tw.prop) return true;
    const m = b.match(/^(bg|fg|b|bt|bb|text|border)-([a-z]+)(?:\/\d+)?$/);
    return !!(m && roles.has(m[2] as string) && TWPROP[m[1] as string] === TWPROP[pre]);
  };
  const s = draft(state);
  pushUndo(s);
  const T = foundAll(s, ids);
  for (const f of T) f.node.t = [...f.node.t.filter((t) => !same(t)), token];
  return okStep(s, [logOk(`${token} on ${T.length}`)]);
}

/** Removes the class at `index` (a click on a class chip). */
export function removeClassAt(state: EditorState, id: string, index: number): Step {
  const f = find(state.doc, id);
  if (!f || !Number.isInteger(index) || index < 0 || index >= f.node.t.length) return failStep(state, "no such class");
  const s = draft(state);
  pushUndo(s);
  const [gone] = (find(s.doc, id) as Found).node.t.splice(index, 1);
  return okStep(s, [logOk(`removed ${gone}`)]);
}

/** Sets an element's own CSS. Empty text removes it. */
export function setNodeCss(state: EditorState, id: string, css: string): Step {
  const f = find(state.doc, id);
  if (!f) return failStep(state, "no such element");
  if ((f.node.css ?? "") === (css.trim() ? css : "")) return okStep(state);
  const s = draft(state);
  pushUndo(s);
  const n = (find(s.doc, id) as Found).node;
  if (css.trim()) n.css = css;
  else delete n.css;
  return okStep(s);
}

/** Sets the document's raw CSS (the "Your CSS" panel). */
export function setUserCss(state: EditorState, css: string): Step {
  if (state.doc.user.css === css) return okStep(state);
  const s = draft(state);
  pushUndo(s);
  s.doc.user.css = css;
  return okStep(s);
}

/** Sets a data value. Keys look like `CART` or `my_key`. */
export function setData(state: EditorState, key: string, value: Data[string]): Step {
  if (!DATAKEY.test(key)) return failStep(state, "data names look like CART");
  const s = draft(state);
  pushUndo(s);
  s.doc.data[key] = value;
  return okStep(s, [logOk(`${key} = ${JSON.stringify(value)}`)]);
}

/** Deletes a data value. */
export function deleteData(state: EditorState, key: string): Step {
  if (!has(state.doc.data, key)) return failStep(state, `no data called ${key}`);
  const s = draft(state);
  pushUndo(s);
  delete s.doc.data[key];
  return okStep(s, [logOk(`removed ${key}`)]);
}

/** Renames a screen. Empty or unchanged names do nothing. */
export function renameScreen(state: EditorState, id: string, name: string): Step {
  const nm = name.trim();
  const sc = state.doc.screens.find((x) => x.id === id);
  if (!sc) return failStep(state, "no such screen");
  if (!nm || nm === sc.name) return okStep(state);
  const s = draft(state);
  pushUndo(s);
  (s.doc.screens.find((x) => x.id === id) as Screen).name = nm;
  return okStep(s, [logOk(`screen is now ${nm}`)]);
}

/** Sets a screen's address bar text (trimmed). An empty string removes it. */
export function setUrl(state: EditorState, screenId: string, url: string): Step {
  if (!state.doc.screens.some((x) => x.id === screenId)) return failStep(state, "no such screen");
  const u = url.trim();
  const s = draft(state);
  pushUndo(s);
  const t = s.doc.screens.find((x) => x.id === screenId) as Screen;
  if (u) t.url = u;
  else delete t.url;
  return okStep(s, [logOk(u ? `url ${u}` : "url cleared")]);
}

/** Puts a screen back to its device preset size (a double click on its handle). */
export function resetScreenSize(state: EditorState, id: string): Step {
  const sc = state.doc.screens.find((x) => x.id === id);
  if (!sc) return failStep(state, "no such screen");
  const P = DEVS[devKey(sc.dev)];
  if (!P) return failStep(state, "no such device");
  const s = draft(state);
  pushUndo(s);
  const t = s.doc.screens.find((x) => x.id === id) as Screen;
  t.w = P.w;
  t.h = P.h;
  return okStep(s, [logOk(`${t.name} back to ${P.w}×${P.h}`)]);
}

/** Moves an element placed with `at-X,Y`: replaces that class, or adds it when there is none. */
export function setAt(state: EditorState, id: string, x: number, y: number): Step {
  if (!find(state.doc, id)) return failStep(state, "no such element");
  if (!Number.isFinite(x) || !Number.isFinite(y)) return failStep(state, "give x and y");
  const s = draft(state);
  pushUndo(s);
  const n = (find(s.doc, id) as Found).node;
  const tok = `at-${Math.round(x)},${Math.round(y)}`;
  const i = n.t.findIndex((t) => AT.test(t));
  if (i >= 0) n.t[i] = tok;
  else n.t.push(tok);
  return okStep(s);
}

/**
 * Saves a drawn stroke as `path-name` and puts a node that uses it inside the host.
 * Points are in the host's own px. An empty name becomes the first free `strokeN`.
 */
export function addDrawnPath(
  state: EditorState,
  o: { name: string; hostId: string; points: readonly Pt[] },
): Step {
  let name = o.name.trim().replace(/^path-/, "");
  if (!name) {
    let i = 1;
    while (has(PATHS, "stroke" + i) || has(state.doc.paths, "stroke" + i)) i++;
    name = "stroke" + i;
  }
  if (!/^[a-z][a-z0-9-]*$/.test(name)) return failStep(state, "path names are lowercase, like squiggle");
  if (has(PATHS, name)) return failStep(state, `${name} is a built-in path`);
  if (!find(state.doc, o.hostId)) return failStep(state, "no such element to draw on");
  const st = pathFromPoints(o.points);
  if (!st) return failStep(state, "too short, draw a longer stroke");
  const s = draft(state);
  pushUndo(s);
  const ids = idsOf(s);
  s.doc.paths[name] = { d: st.d, vb: st.vb };
  const node = {
    id: ids.next(),
    t: [`path-${name}`, `at-${Math.round(st.x)},${Math.round(st.y)}`, `w-[${Math.round(st.w)}px]`, `h-[${Math.round(st.h)}px]`, "sw-3"],
    k: [],
  };
  (find(s.doc, o.hostId) as Found).node.k.push(node);
  commitIds(s, ids);
  s.sel = node.id;
  s.multi = [];
  return okStep(s, [logOk(`path-${name} saved, use it anywhere`)]);
}
