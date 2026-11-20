import type { Decls } from "../types";
import { twColor } from "./colors";
import { clamp, has, r1, r3 } from "./num";
import { FIX, LH, LOFISH, RAD, ROLE, SHD, TRK, TS } from "./tables";

/** The part of the context `util` reads. */
export interface UtilCtx {
  lofi: boolean;
  style: { round: number };
  /** Role names the color classes accept. Falls back to `ROLE`. */
  roles?: ReadonlySet<string>;
}

/** A color from a role, with an optional alpha percent. */
const col = (r: string, a?: number): string =>
  a ? `color-mix(in srgb,var(--c-${r}) ${a}%,transparent)` : `var(--c-${r})`;

/** Spacing value: `4` is 16px, `px`, `auto`, `[12px]`. */
export const SP = (v: string): string | null => {
  if (v === "px") return "1px";
  if (v === "auto") return "auto";
  const a = v.match(/^\[(.+)\]$/);
  if (a) return a[1] as string;
  return /^\d+(\.\d+)?$/.test(v) ? +v * 4 + "px" : null;
};

/** Size value: spacing, plus `full`, `fit` and fractions such as `1/2`. */
export const SZ = (v: string): string | null => {
  if (v === "full") return "100%";
  if (v === "fit") return "fit-content";
  const f = v.match(/^(\d+)\/(\d+)$/);
  if (f && +(f[2] as string)) return r3((+(f[1] as string) / +(f[2] as string)) * 100) + "%";
  return SP(v);
};

export const SPP: Readonly<Record<string, readonly string[]>> = {
  p: ["padding"],
  px: ["padding-left", "padding-right"],
  py: ["padding-top", "padding-bottom"],
  pt: ["padding-top"],
  pr: ["padding-right"],
  pb: ["padding-bottom"],
  pl: ["padding-left"],
  m: ["margin"],
  mx: ["margin-left", "margin-right"],
  my: ["margin-top", "margin-bottom"],
  mt: ["margin-top"],
  mr: ["margin-right"],
  mb: ["margin-bottom"],
  ml: ["margin-left"],
  gap: ["gap"],
};

export const SZP: Readonly<Record<string, readonly string[]>> = {
  w: ["width"],
  h: ["height"],
  sz: ["width", "height"],
  minw: ["min-width"],
  minh: ["min-height"],
  maxw: ["max-width"],
  maxh: ["max-height"],
};

export const RADP: Readonly<Record<string, readonly string[]>> = {
  r: ["border-radius"],
  rt: ["border-top-left-radius", "border-top-right-radius"],
  rb: ["border-bottom-left-radius", "border-bottom-right-radius"],
  rl: ["border-top-left-radius", "border-bottom-left-radius"],
  rr: ["border-top-right-radius", "border-bottom-right-radius"],
};

const RADN: Readonly<Record<string, number>> = { none: 0, sm: 4, md: 8, lg: 12, xl: 16, "2xl": 20, "3xl": 28 };

/** Radius value. Bare `r` and the named steps scale with the style roundness. */
export function radv(k: string | undefined, round: number): string | null {
  if (k === undefined) return r1(8 * round) + "px";
  if (k === "full") return "999px";
  if (k === "btn" || k === "card" || k === "field") return `var(--r-${k})`;
  if (has(RADN, k)) return r1((RADN[k] as number) * round) + "px";
  return SP(k);
}

const obj = (props: readonly string[], v: string): Decls => Object.fromEntries(props.map((p) => [p, v]));

/** Turns one utility token into declarations, or null when it is not a utility. */
export function util(tok: string, ctx: UtilCtx): Decls | null {
  let m: RegExpMatchArray | null;
  const tw = twColor(tok, ctx.lofi);
  if (tw) return { [tw.prop]: tw.c };
  if ((m = tok.match(/^at-(-?\d+),(-?\d+)$/))) return { position: "absolute", left: m[1] + "px", top: m[2] + "px" };
  if (has(FIX, tok)) {
    const f = FIX[tok];
    return typeof f === "function" ? f(ctx) : (f as Decls);
  }
  if ((m = tok.match(/^(-?)(p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap)-(.+)$/))) {
    const neg = m[1] as string;
    const key = m[2] as string;
    const v = SP(m[3] as string);
    if (v === null || (neg && (key[0] !== "m" || v === "auto"))) return null;
    return obj(SPP[key] as string[], neg + v);
  }
  if ((m = tok.match(/^(w|h|sz|minw|minh|maxw|maxh)-(.+)$/))) {
    const v = SZ(m[2] as string);
    return v === null ? null : obj(SZP[m[1] as string] as string[], v);
  }
  if ((m = tok.match(/^(bg|fg|b|bt|bb)-([a-z]+)(?:\/(\d+))?$/)) && (ctx.roles ?? ROLE).has(m[2] as string)) {
    const c = col(m[2] as string, m[3] ? clamp(+m[3], 0, 100) : undefined);
    return m[1] === "bg" ? { "background-color": c } : m[1] === "fg" ? { color: c } : { "border-color": c };
  }
  if ((m = tok.match(/^b-(\d)$/))) return { "border-width": m[1] + "px", "border-style": "solid" };
  if ((m = tok.match(/^t-(.+)$/))) {
    const k = m[1] as string;
    if (has(TS, k)) return { "font-size": TS[k] + "px" };
    const a = k.match(/^\[(.+)\]$/);
    return a ? { "font-size": a[1] as string } : null;
  }
  if ((m = tok.match(/^(r|rt|rb|rl|rr)(?:-(.+))?$/))) {
    const v = radv(m[2], ctx.style.round);
    return v ? obj(RADP[m[1] as string] as string[], v) : null;
  }
  if ((m = tok.match(/^sh(?:-(.+))?$/))) {
    const k = m[1] ?? "";
    if (k === "0") return { "box-shadow": "none" };
    if (!has(SHD, k)) return null;
    return { "box-shadow": ctx.lofi ? LOFISH : (SHD[k] as string) };
  }
  if ((m = tok.match(/^op-(\d+)$/))) return { opacity: String(clamp(+(m[1] as string), 0, 100) / 100) };
  if ((m = tok.match(/^z-(\d+)$/))) return { "z-index": m[1] as string };
  if ((m = tok.match(/^rot-(-?\d+)$/))) return { rotate: m[1] + "deg" };
  if ((m = tok.match(/^g([1-6])$/))) return { display: "grid", "grid-template-columns": `repeat(${m[1]},minmax(0,1fr))` };
  if ((m = tok.match(/^dl-(\d+)$/))) return { "--dl": m[1] + "ms" };
  if ((m = tok.match(/^dur-(\d+)$/))) return { "--dur": m[1] + "ms", "transition-duration": m[1] + "ms" };
  if ((m = tok.match(/^blur-(\d+)$/))) return { filter: `blur(${m[1]}px)` };
  if ((m = tok.match(/^ratio-(\d+):(\d+)$/))) return { "aspect-ratio": `${m[1]}/${m[2]}` };
  if ((m = tok.match(/^lh-(.+)$/)) && has(LH, m[1] as string)) return { "line-height": String(LH[m[1] as string]) };
  if ((m = tok.match(/^trk-(.+)$/)) && has(TRK, m[1] as string)) return { "letter-spacing": TRK[m[1] as string] as string };
  if ((m = tok.match(/^clamp(\d)$/)))
    return { display: "-webkit-box", "-webkit-line-clamp": m[1] as string, "-webkit-box-orient": "vertical", overflow: "hidden" };
  return null;
}
