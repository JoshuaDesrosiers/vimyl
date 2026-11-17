/**
 * The words of the status bar, as pure functions: the run state, the problems summary, the physics and resolution labels,
 * and the tool hint. Every state has a name in text; a color or a blinking pip is never the only signal.
 */
import type { ArtboardNode, Diagnostic, FileNode, SchemaRegistry } from "@griddle/lang";
import { findOwner, rootsOf, walk } from "../model/tree";
import type { Mode } from "../layout/layout";
import type { Tool } from "../app/editor";
import type { PaintTool } from "../paint/tools";
import type { PlayState } from "../play/session";

/** The run state in words: `stopped`, `loading the scene`, or `playing` with the machine states and the entity count. */
export function runLabel(state: PlayState, machines: ReadonlyMap<string, string>, entities: number): string {
  if (state === "stopped") return "stopped";
  if (state === "loading") return "loading the scene";
  const m = [...machines].map(([a, b]) => `${a}: ${b}`).join(", ");
  return `playing${m !== "" ? ` · ${m}` : ""} · ${entities} ${entities === 1 ? "entity" : "entities"}`;
}

/** Counts of errors and warnings, and their text (`2 errors, 1 warning`; `no problems`). */
export function problemSummary(diagnostics: readonly Pick<Diagnostic, "severity">[]): { errors: number; warnings: number; text: string } {
  let errors = 0;
  let warnings = 0;
  for (const d of diagnostics) {
    if (d.severity === "error") errors++;
    else if (d.severity === "warning") warnings++;
  }
  const parts: string[] = [];
  if (errors > 0) parts.push(`${errors} ${errors === 1 ? "error" : "errors"}`);
  if (warnings > 0) parts.push(`${warnings} ${warnings === 1 ? "warning" : "warnings"}`);
  return { errors, warnings, text: parts.length === 0 ? "no problems" : parts.join(", ") };
}

/** One diagnostic as a line: `12:5 error [grd/row-length] row 3 is 11 chars, expected 12`. */
export function problemLine(d: Diagnostic): string {
  return `${d.span.line}:${d.span.col} ${d.severity} [${d.code}] ${d.message}`;
}

/** Whether any node of the artboard uses a physics component. */
export function usesPhysics(file: FileNode, owner: string | null, registry: SchemaRegistry): boolean {
  if (owner === null) return false;
  const o = findOwner(file, owner);
  if (o === null) return false;
  let found = false;
  walk(rootsOf(o), (n) => {
    for (const c of n.components) if (registry.get(c.type)?.category === "Physics") found = true;
  });
  return found;
}

/** `physics rapier2d · 60 Hz fixed`, or `no physics` when the scene has no physics component. */
export function physicsLabel(board: ArtboardNode | null, uses: boolean): string {
  if (!uses) return "no physics";
  return `physics rapier2d · ${board?.physics?.rate ?? 60} Hz fixed`;
}

/** `native 96x64, integer upscale x6`. */
export function nativeLabel(w: number, h: number, scale: number): string {
  return `native ${w}x${h}, integer upscale x${scale}`;
}

/** The cursor position: `x 16  y 48`, or dashes when the pointer is off the artboard. */
export function cursorLabel(c: { x: number; y: number } | null): string {
  return c === null ? "x -  y -" : `x ${c.x}  y ${c.y}`;
}

/** What each paint tool does, for the status bar. Every one says how to use it from the keyboard too. */
export const PAINT_HINTS: Readonly<Record<PaintTool, string>> = {
  pencil: "B pencil: paints the source asset in place, right-click erases, Shift+click draws a line, arrows move the pixel cursor, Space paints",
  eraser: "E eraser: clears pixels of the source asset in place, arrows move the pixel cursor, Space erases",
  fill: "G fill: fills the region of one color, right-click clears it, Space fills at the pixel cursor",
  picker: "I picker: takes the color under the pointer, Space picks at the pixel cursor",
  line: "L line: drag from one pixel to another, hold Space and press arrows for the keyboard",
  rect: "R rectangle: drag for an outline, the FR toggle fills it, hold Space and press arrows for the keyboard",
  marquee: "M select pixels: drag to select, drag inside to move (Alt copies), Space starts and Enter confirms, Ctrl+C X V copy, cut, paste",
};

/** What the current tool and mode let you do. */
export function toolHint(mode: Mode, playing: boolean, tool: Tool = "select"): string {
  if (playing) return "playing: Esc stops, edits apply live and are dropped on Stop unless you keep them";
  if (mode === "code") return "code view: source is read-only here";
  if (mode === "animate") return "animate: timelines and machines of the file";
  if (tool !== "select") return PAINT_HINTS[tool];
  return "select: click to select, drag to move, Shift adds, arrows nudge, Ctrl+wheel zooms";
}
