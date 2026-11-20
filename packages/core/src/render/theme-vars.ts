import type { Doc } from "../doc/model";
import { LOFI, THEMES } from "../lang/tables";
import type { RolePalette, Theme } from "../lang/tables";

/** The reference's default card and field corners in px. Buttons are pills. The document keeps only `round`. */
const CORNERS = { card: 20, field: 12 } as const;

/** The font family a theme uses for `disp`, `body` or `btn` (falls back to body), without quotes. */
export const fontOf = (t: Pick<Theme, "disp" | "body" | "btn">, k: "disp" | "body" | "btn"): string =>
  String(t[k] || t.body).replace(/'/g, "");

/** The theme variables for a screen: `--c-*`, `--f-*` and `--r-*`, plus the font families to load (none in lo-fi). */
export function themeVars(doc: Pick<Doc, "theme">, dark: boolean, lofi: boolean): { vars: string; fonts: string[] } {
  const T = (THEMES[doc.theme] ?? THEMES["fern"]) as Theme;
  const mode = dark ? "dark" : "light";
  const base: RolePalette = T[mode];
  const P: RolePalette = lofi ? LOFI[mode] : base;
  const fallback = dark ? "#5A5A62" : "#B4B4BB";
  const colors = (Object.keys(base) as (keyof RolePalette)[])
    .map((k) => `--c-${k}:${P[k] || (lofi ? fallback : base[k])}`)
    .join(";");
  const fd = fontOf(T, "disp");
  const fb = fontOf(T, "body");
  const fbt = fontOf(T, "btn");
  const g = (n: string): string => (lofi ? "'Geist'" : `'${n}'`);
  const vars =
    `${colors};--f-disp:${g(fd)},'Geist',sans-serif;--f-body:${g(fb)},'Geist',sans-serif;--f-btn:${g(fbt)},'Geist',sans-serif;` +
    `--r-btn:999px;--r-card:${CORNERS.card}px;--r-field:${CORNERS.field}px`;
  return { vars, fonts: lofi ? [] : [fd, fb, fbt] };
}
