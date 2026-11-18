import button from "../../../../examples/button.grd?raw";
import type { ProjectFiles } from "../io/files";

/**
 * The project a first visit opens: one UI component, the pixel button of `examples/button.grd` (fit-to-text, a clipped
 * shine, hover and press states, an artboard that fits its content), ready to select, edit, play and export for a web page.
 * The HUD and platformer examples stay in `examples/` (open them with File > Open). Line breaks are `\n` whatever the
 * checkout did to the file (a Windows checkout has `\r\n`), so the sample is the same text everywhere.
 */
export function sampleFiles(): ProjectFiles {
  return new Map([["button.grd", lf(button)]]);
}

const lf = (text: string): string => text.replace(/\r\n?/g, "\n");
