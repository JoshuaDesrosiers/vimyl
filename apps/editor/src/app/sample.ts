import hud from "../../../../examples/hud.grd?raw";
import type { ProjectFiles } from "../io/files";

const scripts = import.meta.glob("../../../../examples/scripts/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/**
 * The project a first visit opens: the reference HUD of the repository (`examples/hud.grd` and its scripts), so the editor
 * starts with something to select, edit and play. File > New project starts an empty one. Line breaks are `\n` whatever the
 * checkout did to the files (a Windows checkout has `\r\n`), so the sample is the same text everywhere.
 */
export function sampleFiles(): ProjectFiles {
  const files: ProjectFiles = new Map([["hud.grd", lf(hud)]]);
  for (const [path, text] of Object.entries(scripts)) files.set(`scripts/${path.slice(path.lastIndexOf("/") + 1)}`, lf(text));
  return files;
}

const lf = (text: string): string => text.replace(/\r\n?/g, "\n");
