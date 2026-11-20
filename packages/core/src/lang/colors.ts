import { TWC, TWPROP, TWRX } from "./tables";
import { has } from "./num";

const GRAYS = /^(slate|gray|zinc|neutral|stone)$/;

/**
 * Resolves a Tailwind color token such as `bg-sky-500/40` to a CSS property and color.
 * In lo-fi, chromatic palettes map to `neutral` at the same shade. A `/NN` alpha becomes a hex suffix.
 * Returns null when the token is not a Tailwind color.
 */
export function twColor(tok: string, lofi: boolean): { prop: string; c: string } | null {
  const m = tok.match(TWRX);
  if (!m) return null;
  const prefix = m[1] as string;
  const name = m[2] as string;
  let c: string;
  if (m[3]) {
    const shade = +m[3];
    const pal = has(TWC, name) ? TWC[name] : undefined;
    const hex = pal?.[shade];
    if (!hex) return null;
    c = hex;
    if (lofi && !GRAYS.test(name)) c = TWC["neutral"]?.[shade] ?? hex;
  } else if (name === "black") c = "#000000";
  else if (name === "white") c = "#ffffff";
  else if (name === "transparent") c = "transparent";
  else if (name === "current") c = "currentColor";
  else return null;
  if (m[4] && c[0] === "#") {
    const a = Math.round(Math.min(100, +m[4]) * 2.55)
      .toString(16)
      .padStart(2, "0");
    c += a;
  }
  return { prop: TWPROP[prefix] as string, c };
}
