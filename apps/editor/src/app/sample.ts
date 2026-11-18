import button from "../../../../examples/button.grd?raw";
import hud from "../../../../examples/hud.grd?raw";
import type { ProjectFiles } from "../io/files";

const scripts = import.meta.glob("../../../../examples/scripts/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/**
 * The project a first visit opens: a pixel button (`examples/button.grd`: fit-to-text, a clipped shine, hover and press
 * states) as the active document, and the reference HUD with its scripts (`examples/hud.grd`) beside it, so the editor
 * starts with something to select, edit and play. File > New project starts an empty one. Line breaks are `\n` whatever the
 * checkout did to the files (a Windows checkout has `\r\n`), so the sample is the same text everywhere.
 */
export function sampleFiles(): ProjectFiles {
  const files: ProjectFiles = new Map([
    ["button.grd", lf(button)],
    ["hud.grd", lf(hud)],
  ]);
  for (const [path, text] of Object.entries(scripts)) files.set(`scripts/${path.slice(path.lastIndexOf("/") + 1)}`, lf(text));
  return files;
}

const lf = (text: string): string => text.replace(/\r\n?/g, "\n");
