import type { RunState } from "../data/run";
import { interp } from "../data/cond";
import type { ElState } from "../doc/model";
import { compile } from "../lang/compile";
import { lorem } from "../lang/lorem";
import type { Compiled, Ctx, Decls, Node } from "../types";
import { esc } from "./escape";

/** What the renderer needs besides the document: run mode and the editor's selection marks. */
export interface NodeOpts {
  /** The running prototype, or null in the editor. Run mode marks clickable elements with `act` and skips selection marks. */
  run: RunState | null;
  sel?: string | null | undefined;
  multi?: readonly string[] | undefined;
  /** The element state the editor previews (`pv-hov`, ...). */
  state?: ElState | undefined;
  match?: ReadonlySet<string> | undefined;
  tgt?: string | null | undefined;
  made?: ReadonlySet<string> | undefined;
  /** Ids whose entrance animation and path drawing play now. */
  animIds?: ReadonlySet<string> | undefined;
}

/** What rendering collects besides the markup. */
export interface Acc {
  css: string[];
  hidden: Set<string>;
  fonts: Set<string>;
  /** Animating lazy elements rendered so far, which sets each one's turn to arrive. */
  lazy: number;
}

/** A stable hash of a node id, 0 to 179, that jitters lazy arrival. */
const lazyJitter = (id: string): number => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 180;
};

/** Declarations as `k:v;k:v`. */
export const decls = (o: Decls): string =>
  Object.entries(o)
    .map(([k, v]) => `${k}:${v}`)
    .join(";");

/** Text markup: the text, or in lo-fi one bar per word. */
export function textHTML(s: string, lofi: boolean): string {
  if (!lofi) return `<span class="tx">${esc(s)}</span>`;
  const bars = s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `<i style="width:${Math.max(0.6, w.length * 0.52).toFixed(2)}em"></i>`)
    .join("");
  return `<span class="tx lo">${bars}</span>`;
}

/** The image URL for a `src-` value: a quoted URL, or a named asset. */
export function srcUrl(s: string, assets: Readonly<Record<string, string>> | undefined): string {
  if (s[0] === '"') return s.replace(/^"|"$/g, "");
  return assets?.[s] ?? "";
}

const STATE_RULES: readonly (readonly ["hov" | "prs" | "foc", string])[] = [
  ["hov", ":hover"],
  ["prs", ":active"],
  ["foc", ":focus-within"],
];

function contentHTML(n: Node, R: Compiled, ctx: Ctx, drawing: boolean, run: RunState | null): string {
  const c = R.content;
  if (!c) return "";
  switch (c.kind) {
    case "text": {
      if (run && R.bind) {
        const v = run.data[R.bind];
        const val = typeof v === "string" ? v : "";
        return `<span class="bind" contenteditable="plaintext-only" spellcheck="false" data-bind="${esc(R.bind)}" data-ph="${esc(interp(c.text, ctx.data))}">${esc(val)}</span>`;
      }
      return textHTML(interp(c.text, ctx.data), ctx.lofi);
    }
    case "lorem":
      return textHTML(lorem(n.id, c.n, c.heading), ctx.lofi);
    case "ico":
      return ctx.lofi ? `<i class="lico"></i>` : `<span class="ms${R.solid ? " fill" : ""}">${esc(c.name)}</span>`;
    case "path":
      return `<svg class="pth${R.pdraw && drawing ? " draw" : ""}" viewBox="${esc(c.vb)}" preserveAspectRatio="none"><path d="${esc(c.d)}" vector-effect="non-scaling-stroke"/></svg>`;
    case "img": {
      const u = R.src ? srcUrl(R.src, ctx.assets) : "";
      if (ctx.lofi)
        return `<svg class="phx" viewBox="0 0 100 100" preserveAspectRatio="none"><line x1="0" y1="0" x2="100" y2="100"/><line x1="100" y1="0" x2="0" y2="100"/></svg>`;
      return u ? `<img class="phimg" src="${esc(u)}" alt="" draggable="false">` : `<i class="phi"></i>`;
    }
  }
}

/** Renders one node and its children. Pushes the node's CSS, hidden id and fonts into `acc`. */
export function renderNode(
  n: Node,
  ctx: Ctx,
  opts: NodeOpts,
  acc: Acc,
  parent: Compiled | null,
  idx: number,
): string {
  const R = compile(n, ctx);
  const id = "n-" + n.id;
  const base: Decls = { ...R.base };
  if (R.isOn) Object.assign(base, R.on);
  if (base["display"] === "none") acc.hidden.add(n.id);
  if (!ctx.lofi) for (const f of R.fonts ?? []) acc.fonts.add(f);
  const animating = !!opts.animIds?.has(n.id);

  const lazy = R.lazy !== null;
  const lz = lazy && animating;
  if (lazy) {
    base["isolation"] = "isolate";
    if (!base["position"]) base["position"] = "relative";
  }

  const names: string[] = [];
  if (R.anim && animating && !lz) names.push("gin-" + R.anim);
  if (R.loop) names.push("gl-" + R.loop);
  if (names.length) {
    base["animation-name"] = names.join(",");
    if (R.loop) {
      base["animation-iteration-count"] = names.length > 1 ? "1,infinite" : "infinite";
      base["animation-duration"] = names.length > 1 ? "var(--dur,.55s),1.6s" : R.loop === "spin" ? "1.2s" : "1.6s";
      if (R.loop === "spin") base["animation-timing-function"] = "linear";
    }
  }

  acc.css.push(`#${id}{${decls(base)}}`);
  if (n.css) acc.css.push(`#${id}{${n.css}}`);
  for (const [s, sel] of STATE_RULES)
    if (Object.keys(R[s]).length) acc.css.push(`#${id}${sel},#${id}.pv-${s}{${decls(R[s])}}`);
  if (!R.isOn && Object.keys(R.on).length) acc.css.push(`#${id}.pv-on{${decls(R.on)}}`);
  if (R.grab)
    acc.css.push(
      `#${id}::before{content:"";align-self:center;width:38px;height:5px;border-radius:9px;background:var(--c-line);margin:-6px 0 4px;flex:none}`,
    );

  const inner = contentHTML(n, R, ctx, animating, opts.run);
  let cls = "nd" + R.userClasses.map((c) => " u-" + c).join("");
  if (R.content?.kind === "img") cls += " isimg";
  if (R.content?.kind === "path") cls += " ispath";
  if (opts.run) {
    if (R.click.length || Object.keys(R.swipe).length) cls += " act";
    if (R.events.length || R.bind) cls += " ev";
  } else {
    if (n.id === opts.sel) {
      cls += " is-sel";
      if (opts.state && opts.state !== "idle") cls += " pv-" + opts.state;
    }
    if (opts.multi?.includes(n.id)) cls += " is-multi";
    if (opts.match?.has(n.id)) cls += " is-match";
    if (n.id === opts.tgt && n.id !== opts.sel) cls += " is-tgt";
    if (opts.made?.has(n.id)) cls += " is-new";
  }
  if (lz) cls += " lz";
  const vars: string[] = [];
  if (parent?.stg) vars.push(`--stg:${idx * 70}ms`);
  if (lz) vars.push(`--lz:${(R.lazy ?? 0) + acc.lazy++ * 160 + lazyJitter(n.id)}ms`);
  const tab = opts.run && R.events.some((e) => e.on === "focus" || e.on === "focuslost" || e.on === "key") ? " tabindex=\"0\"" : "";
  const st = vars.length ? ` style="${vars.join(";")}"` : "";
  const kids = n.k.map((k, i) => renderNode(k, ctx, opts, acc, R, i)).join("");
  return `<div class="${esc(cls)}" id="${esc(id)}" data-id="${esc(n.id)}"${tab}${st}>${inner}${kids}</div>`;
}
