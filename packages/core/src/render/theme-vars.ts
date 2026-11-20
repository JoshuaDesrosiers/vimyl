import type { Doc } from "../doc/model";
import { activeTheme, defaultStyle } from "../doc/model";
import { LOFI } from "../lang/tables";
import type { RolePalette, Theme } from "../lang/tables";
import { r1 } from "../lang/num";

/** The font family a theme uses for `disp`, `body` or `btn` (falls back to body), without quotes. */
export const fontOf = (t: Pick<Theme, "disp" | "body" | "btn">, k: "disp" | "body" | "btn"): string =>
  String(t[k] || t.body).replace(/'/g, "");

/** The theme variables for a screen: `--c-*`, `--f-*` and `--r-*`, plus the font families to load (none in lo-fi). */
export function themeVars(doc: Pick<Doc, "theme"> & Partial<Pick<Doc, "brand" | "style">>, dark: boolean, lofi: boolean): { vars: string; fonts: string[] } {
  const T = activeTheme({ theme: doc.theme, brand: doc.brand ?? {} });
  const st = doc.style ?? defaultStyle();
  const rb = st.btn === "pill" ? "999px" : st.btn === "square" ? `${r1(3 * st.round)}px` : `${r1(10 * st.round)}px`;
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
    `--r-btn:${rb};--r-card:${st.card}px;--r-field:${st.field}px`;
  return { vars, fonts: lofi ? [] : [fd, fb, fbt] };
}
