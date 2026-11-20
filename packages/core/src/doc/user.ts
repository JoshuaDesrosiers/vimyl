import type { Env, Node } from "../types";
import { makeIds } from "../ids";
import { lex } from "../lang/lex";
import { has } from "../lang/num";
import { KITS, PAT } from "../lang/tables";
import { valid, catOf } from "../lang/validate";
import { pushUndo } from "./history";
import type { Doc, EditorState, Found, Step } from "./model";
import { activeTheme, draft, failStep, find, logOk, okStep } from "./model";
import { targets } from "./select";

const UNAME = /^[a-z][a-z0-9-]*$/;
const isOp = (t: string): boolean => /^[>+^()]/.test(t);

/**
 * Scopes user CSS to the prototype. Each `.c` becomes `.u-c` under `:is(#world,#pStage) .dev`,
 * and `@keyframes` bodies are left alone. Also returns the class names the CSS defines.
 */
export function scopeCSS(src: string): { css: string; classes: Set<string> } {
  const classes = new Set<string>();
  const text = String(src || "").replace(/\/\*[\s\S]*?\*\//g, "");
  let out = "";
  const stack: string[] = [];
  const re = /([^{}]*)([{}])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const txt = m[1] as string;
    if (m[2] === "}") {
      out += txt + "}";
      stack.pop();
      continue;
    }
    const sel = txt.trim();
    if (sel.startsWith("@")) {
      stack.push(/^@(-webkit-)?keyframes/.test(sel) ? "kf" : "at");
      out += sel + "{";
      continue;
    }
    if (stack.includes("kf") || stack.includes("rule")) {
      stack.push("in");
      out += txt + "{";
      continue;
    }
    stack.push("rule");
    out +=
      sel
        .split(",")
        .map((part) => {
          const p = part.trim().replace(/\.([A-Za-z_][\w-]*)/g, (_, c: string) => {
            classes.add(c);
            return ".u-" + c;
          });
          return /^(:root|body|html)$/.test(p) ? ":is(#world,#pStage) .dev" : ":is(#world,#pStage) .dev " + p;
        })
        .join(",") + "{";
  }
  return { css: out, classes };
}

/** Writes a node and its subtree as a tree expression (`col` stands in for an empty class list). */
export const serNode = (n: Node): string => {
  const t = n.t.length ? n.t.join(" ") : "col";
  return n.k.length ? t + " > " + n.k.map((c) => (c.k.length ? "(" + serNode(c) + ")" : serNode(c))).join(" + ") : t;
};

/** The language `Env` for a document: user aliases and kits, CSS class names, paths and screen names. */
export function env(s: { doc: Doc }, ids: { next(): string } = makeIds(s.doc.uid + 1)): Env {
  const userPats: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(s.doc.user.pats)) userPats[k] = lex(v);
  return {
    ids,
    kits: s.doc.user.kits,
    user: scopeCSS(s.doc.user.css).classes,
    userPats,
    paths: s.doc.paths,
    roles: new Set(Object.keys(activeTheme(s.doc).light)),
    assets: s.doc.assets,
    screens: s.doc.screens,
  };
}

/** Adds a user alias (`kit` false) or kit (`kit` true) to a working state. Returns an error text, or the ok log. */
function defIn(s: EditorState, rawName: string, rawBody: string, kit: boolean): { ok: true; text: string } | { ok: false; text: string } {
  const name = String(rawName || "").replace(/^@/, "").trim();
  const body = String(rawBody || "").trim();
  if (!UNAME.test(name)) return { ok: false, text: "names are lowercase, like hero-card" };
  if (!body) return { ok: false, text: `give it some classes: :def ${name} col gap-4 p-6` };
  if (kit) {
    if (has(KITS, name) && !has(s.doc.user.kits, name)) return { ok: false, text: `@${name} is a built-in kit` };
    s.doc.user.kits[name] = body;
    return { ok: true, text: `@${name} is ready · type @${name}` };
  }
  const e = env(s);
  if ((has(PAT, name) || valid(name, e)) && !has(s.doc.user.pats, name)) return { ok: false, text: `${name} is already a class` };
  const bad = lex(body).filter((t) => !isOp(t) && !valid(t, e) && t !== name);
  if (bad.length) return { ok: false, text: `not classes: ${bad.join(" ")}` };
  s.doc.user.pats[name] = body;
  return { ok: true, text: `${name} = ${body}` };
}

/**
 * `:def name classes` or, with `kit`, `:def @name expression`.
 * The name must match `^[a-z][a-z0-9-]*$` and not already be a class. Every class in an alias body must be valid.
 */
export function defUser(state: EditorState, name: string, body: string, kit = false): Step {
  const s = draft(state);
  const r = defIn(s, name, body, kit);
  return r.ok ? okStep(s, [logOk(r.text)]) : failStep(state, r.text);
}

/** `:undef`: removes a user alias or kit. */
export function undefUser(state: EditorState, rawName: string): Step {
  const name = String(rawName || "").replace(/^@/, "").trim();
  const s = draft(state);
  if (has(s.doc.user.pats, name)) delete s.doc.user.pats[name];
  else if (has(s.doc.user.kits, name)) delete s.doc.user.kits[name];
  else return failStep(state, `${name} isn't one of yours`);
  return okStep(s, [logOk(`removed ${name}`)]);
}

/**
 * `:mk name`: bundles the style classes of the first selected element into an alias.
 * Content, action and data classes stay out. On every selected element that carries all the bundled classes
 * (and always on the first), they are replaced by `name`.
 */
export function mk(state: EditorState, rawName: string): Step {
  const name = rawName.trim();
  if (!targets(state).length) return failStep(state, "select something first");
  const s = draft(state);
  const T = targets(s);
  const first = T[0] as Found;
  const userPats = Object.fromEntries(Object.entries(s.doc.user.pats).map(([k, v]) => [k, lex(v)]));
  const keep = (t: string): boolean => isOp(t) || ["content", "act", "data"].includes(catOf(t, userPats)) || t === name;
  const toks = first.node.t.filter((t) => !keep(t));
  if (!toks.length) return failStep(state, "nothing to bundle: the selection has no style classes");
  const r = defIn(s, name, toks.join(" "), false);
  if (!r.ok) return failStep(state, r.text);
  pushUndo(s);
  for (const f of T) {
    const same = toks.every((t) => f.node.t.includes(t));
    if (!same && f !== first) continue;
    f.node.t = [name, ...f.node.t.filter((t) => !toks.includes(t))];
  }
  return okStep(s, [
    logOk(r.text),
    logOk(`${name} = ${toks.join(" ")} · now on ${T.length} element${T.length > 1 ? "s" : ""}`),
  ]);
}

/** `:kit name`: saves the selected element and its subtree as a user kit. */
export function kitFrom(state: EditorState, name: string): Step {
  const f = find(state.doc, state.sel);
  if (!f) return failStep(state, "select something first");
  return defUser(state, name.trim(), serNode(f.node), true);
}
