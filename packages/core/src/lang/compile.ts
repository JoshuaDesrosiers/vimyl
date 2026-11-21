import { evalCond } from "../data/cond";
import type { Compiled, CompiledEvent, Ctx, Env, EventOn, Node, PathDef, SwipeKey } from "../types";
import { clamp, has } from "./num";
import { BP, KITS, PAT, PATHS } from "./tables";
import { util } from "./util";

type Bucket = "base" | "hov" | "prs" | "foc" | "on";

const STATES: ReadonlySet<string> = new Set(["hov", "prs", "foc", "on"]);
const VARIANTS = /^(dark|light|lo|hi|mob|tab|desk|hov|prs|foc|on|sm|md|lg|xl|2xl):(.+)$/;
const COND_SUFFIX = /^(.+?)\*(!?[A-Za-z_]\w*(?:(?:==|!=|>=|<=|>|<).+)?)$/;
const MAX_DEPTH = 6;

/** A fresh, empty compiled record. */
export function newCompiled(): Compiled {
  return {
    base: {},
    hov: {},
    prs: {},
    foc: {},
    on: {},
    content: null,
    anim: null,
    loop: null,
    lazy: null,
    stg: false,
    isOn: false,
    solid: false,
    grab: false,
    pdraw: false,
    click: [],
    delay: 0,
    swipe: {},
    sens: {},
    tr: null,
    events: [],
    bind: null,
    userClasses: [],
    unknown: [],
  };
}

/** Lowercase, dash-separated form of a name, used to match screen references and build addresses. */
export const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Finds a screen by 1-based number, name, or slug. Quotes around the reference are ignored. */
export function screenBy(ref: string, screens: readonly { name: string }[]): { name: string } | null {
  if (!ref) return null;
  const q = ref.replace(/^"|"$/g, "");
  if (/^\d+$/.test(q)) return screens[+q - 1] ?? null;
  return screens.find((s) => s.name.toLowerCase() === q.toLowerCase() || slug(s.name) === slug(q)) ?? null;
}

const navOk = (r: string, env: Pick<Env, "screens">): boolean => r === "back" || !!screenBy(r, env.screens);

const actOk = (a: string, env: Pick<Env, "screens">): boolean =>
  a === "back" ||
  a === "play" ||
  /^(toggle|inc|dec|show|hide)-[A-Za-z_]\w*$/.test(a) ||
  /^set-[A-Za-z_]\w*=.+$/.test(a) ||
  !!screenBy(a, env.screens);

const KEY_NAMES: ReadonlySet<string> = new Set(["enter", "esc", "space", "tab", "backspace", "up", "down", "left", "right"]);
const keyOk = (k: string): boolean => KEY_NAMES.has(k) || /^[a-z0-9]$/.test(k);

/** Event token shapes, in match order: the `-lost` forms come before their plain forms. */
const EVENT_RX: readonly (readonly [RegExp, EventOn])[] = [
  [/^focus-lost-(.+)$/, "focuslost"],
  [/^hover-lost-(.+)$/, "hoverlost"],
  [/^after-(\d+)-(.+)$/, "after"],
  [/^every-(\d+)-(.+)$/, "every"],
  [/^key-([a-z0-9]+)-(.+)$/, "key"],
  [/^(focus|hover|hold|dbl|seen)-(.+)$/, "focus"],
];

/** Parses an event token into its event, or null when it is not one or its action or key is invalid. */
function eventOf(tok: string, env: Pick<Env, "screens">): { ev: CompiledEvent } | "bad" | null {
  for (const [rx, on] of EVENT_RX) {
    const m = tok.match(rx);
    if (!m) continue;
    if (on === "after" || on === "every" || on === "key") {
      const act = m[2] as string;
      if (!actOk(act, env)) return "bad";
      if (on === "key") return keyOk(m[1] as string) ? { ev: { on, act, key: m[1] as string } } : "bad";
      const ms = +(m[1] as string);
      return on === "every" && ms < 100 ? "bad" : { ev: { on, act, ms } };
    }
    if (on === "focuslost" || on === "hoverlost") {
      const act = m[1] as string;
      return actOk(act, env) ? { ev: { on, act } } : "bad";
    }
    const act = m[2] as string;
    return actOk(act, env) ? { ev: { on: m[1] as EventOn, act } } : "bad";
  }
  return null;
}

/** Resolves `path-name` or `path-"M…"` to path data. User paths win over the built-ins. */
function pathOf(n: string, paths: Record<string, PathDef>): PathDef | null {
  if (n[0] === '"') {
    const d = n.replace(/^"|"$/g, "").trim();
    return d && /^[Mm]/.test(d) ? { d, vb: "0 0 100 100" } : null;
  }
  const u = has(paths, n) ? paths[n] : undefined;
  if (u) return u;
  return has(PATHS, n) ? { d: PATHS[n] as string, vb: "0 0 100 100" } : null;
}

const srcOk = (s: string, env: Pick<Env, "assets">): boolean =>
  s[0] === '"' ? s.length > 2 : !!(env.assets && has(env.assets, s) && env.assets[s]);

const HEADING_TOKS = ["f-disp", "t-2xl", "bold", "lh-tight", "trk-tight"];

/**
 * Applies one token to `R`, writing declarations into bucket `b`.
 * Returns true when the token means something, even if its variant is switched off right now.
 */
export function applyTok(tok: string, R: Compiled, b: Bucket, ctx: Ctx, depth = 0): boolean {
  let m: RegExpMatchArray | null;
  if (depth > MAX_DEPTH) return false;

  const cm = tok.match(COND_SUFFIX);
  if (cm) {
    const base = cm[1] as string;
    const ok = evalCond(cm[2] as string, ctx.data);
    if (base === "show") {
      if (!ok) R[b].display = "none";
      return true;
    }
    if (base === "hidden" || base === "hide") {
      if (ok) R[b].display = "none";
      return true;
    }
    return ok ? applyTok(base, R, b, ctx, depth + 1) : applyTok(base, newCompiled(), "base", ctx, depth + 1);
  }

  if ((m = tok.match(/^src-(.+)$/))) {
    const s = m[1] as string;
    if (!srcOk(s, ctx)) return false;
    R.src = s;
    if (!R.content) R.content = { kind: "img" };
    return true;
  }
  if ((m = tok.match(/^f-\[(.+)\]$/))) {
    const f = (m[1] as string).replace(/_/g, " ");
    const name = f.replace(/['"]/g, "").trim();
    if (name) {
      const fonts = (R.fonts ??= []);
      if (!fonts.includes(name)) fonts.push(name);
    }
    R[b]["font-family"] = "'" + f + "',var(--f-body)";
    return true;
  }
  if ((m = tok.match(/^path-(.+)$/))) {
    const pd = pathOf(m[1] as string, ctx.paths);
    if (!pd) return false;
    R.content = { kind: "path", d: pd.d, vb: pd.vb };
    return true;
  }
  if ((m = tok.match(/^sw-(\d+(?:\.\d+)?)$/))) {
    R[b]["--sw"] = m[1] + "px";
    return true;
  }
  if (tok === "draw") {
    R.pdraw = true;
    return true;
  }
  if ((m = tok.match(/^click-delay-(\d+)$/))) {
    R.delay = +(m[1] as string);
    return true;
  }
  if ((m = tok.match(/^click-(.+)$/))) {
    if (!actOk(m[1] as string, ctx)) return false;
    R.click.push(m[1] as string);
    return true;
  }
  if ((m = tok.match(/^(sl|sr|su|sd)-(\d)$/))) {
    R.sens[m[1] as SwipeKey] = +(m[2] as string);
    return true;
  }
  if ((m = tok.match(/^(sl|sr|su|sd)-(.+)$/))) {
    if (!navOk(m[2] as string, ctx)) return false;
    R.swipe[m[1] as SwipeKey] = m[2] as string;
    return true;
  }
  if ((m = tok.match(/^tr-(fade|up|down|push|back|none)$/))) {
    R.tr = m[1] as string;
    return true;
  }
  const ev = eventOf(tok, ctx);
  if (ev) {
    if (ev === "bad") return false;
    R.events.push(ev.ev);
    return true;
  }
  if ((m = tok.match(/^type-([A-Za-z_]\w*)$/))) {
    R.bind = m[1] as string;
    return true;
  }
  if ((m = tok.match(VARIANTS))) {
    const v = m[1] as string;
    const rest = m[2] as string;
    const bp = has(BP, v) ? (BP[v] as number) : undefined;
    const off =
      (v === "dark" && !ctx.dark) ||
      (v === "light" && ctx.dark) ||
      (v === "lo" && !ctx.lofi) ||
      (v === "hi" && ctx.lofi) ||
      (v === "mob" && ctx.dev !== "mobile") ||
      (v === "desk" && ctx.dev === "mobile") ||
      (v === "tab" && ctx.dev !== "tablet") ||
      (bp !== undefined && (ctx.w || 390) < bp);
    if (off) return applyTok(rest, newCompiled(), "base", ctx, depth + 1);
    return applyTok(rest, R, STATES.has(v) ? (v as Bucket) : b, ctx, depth + 1);
  }
  if (tok[0] === '"') {
    R.content = { kind: "text", text: tok.replace(/^"|"$/g, "") };
    return true;
  }
  if ((m = tok.match(/^li([ph])(\d+)$/))) {
    const heading = m[1] === "h";
    R.content = { kind: "lorem", n: clamp(+(m[2] as string), 1, 200), heading };
    if (heading) HEADING_TOKS.forEach((t) => applyTok(t, R, b, ctx, depth + 1));
    return true;
  }
  if ((m = tok.match(/^img(?:-(\d+):(\d+))?$/))) {
    R.content = { kind: "img" };
    Object.assign(R[b], { "aspect-ratio": m[1] ? `${m[1]}/${m[2]}` : "4/3", width: "100%" });
    return true;
  }
  if ((m = tok.match(/^ico-([a-z0-9_]+)$/))) {
    R.content = { kind: "ico", name: m[1] as string };
    return true;
  }
  if (tok === "solid") {
    R.solid = true;
    return true;
  }
  if (tok === "on") {
    R.isOn = true;
    return true;
  }
  if (tok === "stg") {
    R.stg = true;
    return true;
  }
  if (tok === "lazy") {
    R.lazy = 350;
    return true;
  }
  if ((m = tok.match(/^lazy-(\d{1,5})$/))) {
    R.lazy = Math.min(+(m[1] as string), 10000);
    return true;
  }
  if (tok === "grab") {
    R.grab = true;
    return true;
  }
  if (has(PAT, tok)) {
    (PAT[tok] as readonly string[]).forEach((t) => applyTok(t, R, b, ctx, depth + 1));
    return true;
  }
  if (has(ctx.userPats, tok)) {
    (ctx.userPats[tok] as readonly string[]).forEach((t) => applyTok(t, R, b, ctx, depth + 1));
    return true;
  }
  if ((m = tok.match(/^in-(fade|up|down|left|right|pop|blur)$/))) {
    R.anim = m[1] as string;
    return true;
  }
  if ((m = tok.match(/^loop-(pulse|float|spin|wiggle|bounce)$/))) {
    R.loop = m[1] as string;
    return true;
  }
  const d = util(tok, ctx);
  if (d) {
    Object.assign(R[b], d);
    return true;
  }
  return false;
}

/** Compiles a node's classes into declarations, content and interaction metadata. Never throws. */
export function compile(n: Node, ctx: Ctx): Compiled {
  const R = newCompiled();
  for (const t of n.t) {
    const ok = applyTok(t, R, "base", ctx);
    if (ctx.user.has(t)) R.userClasses.push(t);
    else if (!ok) R.unknown.push(t);
  }
  return R;
}

/** Whether `name` is a kit, built-in or user. */
export const kitExists = (name: string, env: Pick<Env, "kits">): boolean => has(env.kits, name) || has(KITS, name);

/** The context `valid` compiles under: light, hi-fi, phone, no data. */
export const defaultCtx = (env: Env): Ctx => ({
  ...env,
  dark: false,
  lofi: false,
  dev: "mobile",
  w: 390,
  data: {},
  style: { round: 1 },
});
