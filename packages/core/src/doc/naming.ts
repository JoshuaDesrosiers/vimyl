import type { Dev, Node } from "../types";
import { has } from "../lang/num";
import { BP, DEVS, PAT } from "../lang/tables";
import { devKey } from "./screens";

const isPat = (x: string): boolean => has(PAT, x);

/** A short label for an element in the layer list: pattern or layout, then its text, lorem, icon or image. */
export function nameOf(n: Pick<Node, "t">): string {
  const t = n.t;
  const q = t.find((x) => x[0] === '"');
  const pat = t.find((x) => isPat(x) && x !== "screen");
  const lo = t.find((x) => /^li[ph]\d+$/.test(x));
  const ic = t.find((x) => /^ico-/.test(x));
  const im = t.find((x) => /^img/.test(x));
  const lay = t.find((x) => /^(row|col|g\d|stack|strip)$/.test(x));
  const main = pat || (!q && !lo && !ic && !im ? lay : "");
  const label = q ? q.slice(1, -1) : lo || (ic && ic.slice(4)) || im || "";
  return [main, label].filter(Boolean).join(" · ") || (t[0] === "screen" ? "screen" : t.slice(0, 2).join(" ")) || "box";
}

/** The Material Symbols icon for an element in the layer list. */
export function iconOf(n: Pick<Node, "t">): string {
  const t = n.t;
  if (t.includes("screen")) return "smartphone";
  if (t.some((x) => x[0] === '"')) return "title";
  if (t.some((x) => /^li[ph]/.test(x))) return "notes";
  if (t.some((x) => /^img/.test(x)) || t.includes("ava")) return "image";
  if (t.some((x) => /^ico-/.test(x))) return "interests";
  if (t.some((x) => /^click-/.test(x))) return "touch_app";
  if (t.some(isPat)) return "widgets";
  if (t.some((x) => /^g\d$/.test(x))) return "grid_view";
  if (t.includes("row") || t.includes("strip")) return "view_column";
  return "check_box_outline_blank";
}

/** The icon for a screen's device type. */
export const devIco = (dev: Dev | string): string => (DEVS[devKey(dev)] ?? (DEVS["phone"] as { ico: string })).ico;

/** The widest breakpoint a width reaches: `2xl`, `xl`, `lg`, `md`, `sm`, else `base`. */
export function bpOf(w: number): string {
  const order = ["2xl", "xl", "lg", "md", "sm"];
  for (const k of order) if (w >= (BP[k] as number)) return k;
  return "base";
}
