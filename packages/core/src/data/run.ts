import type { Compiled, Data, SwipeKey } from "../types";
import { parseAction } from "./actions";
import type { Action } from "./actions";

export { screenBy } from "./actions";

/** The state of a `:run` session. `data` is kept apart from the document's data so a run can be reset. */
export interface RunState {
  screenId: string;
  history: string[];
  data: Data;
  tr: string;
  /** Counts up on `play` and on every navigation; the studio restarts entrance animations when it changes. */
  replay: number;
}

/** Looks up the compiled interaction metadata of an element id, or null when it is gone. */
export type CompileOf = (id: string) => Pick<Compiled, "click" | "delay" | "tr" | "swipe" | "sens"> | null;

/** Default transition for each swipe direction. */
export const TRMAP: Readonly<Record<SwipeKey, string>> = { sl: "push", sr: "back", su: "up", sd: "down" };
/** Swipe distance thresholds in px, indexed by sensitivity 1–5 (index 0 is unused). */
export const SENS: readonly number[] = [0, 150, 110, 70, 45, 25];

/** Starts a run on the given screen, else the selected node's screen, else the first screen. Copies the document data. */
export function startRun(
  doc: { screens: readonly { id: string }[]; data: Data },
  selScreenId?: string,
): RunState {
  const sel = selScreenId !== undefined ? doc.screens.find((s) => s.id === selScreenId) : undefined;
  const screenId = (sel ?? doc.screens[0])?.id ?? "";
  return { screenId, history: [], data: { ...doc.data }, tr: "fade", replay: 0 };
}

/** The first element in the chain (tapped element up to the root) that has click actions. */
export function resolveTap(
  chain: readonly string[],
  compileOf: CompileOf,
): { id: string; actions: Action[]; delay: number; tr: string | null } | null {
  for (const id of chain) {
    const c = compileOf(id);
    if (c && c.click.length) {
      const actions = c.click.map(parseAction).filter((a): a is Action => a !== null);
      return { id, actions, delay: c.delay, tr: c.tr };
    }
  }
  return null;
}

/**
 * Works out which swipe a drag triggers. The larger axis picks the direction, and 12px or less is not a swipe.
 * The first element with a swipe for that direction decides: it fires only if the drag reaches its threshold.
 */
export function resolveSwipe(
  chain: readonly string[],
  compileOf: CompileOf,
  dx: number,
  dy: number,
): { id: string; dir: SwipeKey; action: Action; tr: string } | null {
  const dist = Math.max(Math.abs(dx), Math.abs(dy));
  if (dist <= 12) return null;
  const dir: SwipeKey = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "sl" : "sr") : dy < 0 ? "su" : "sd";
  for (const id of chain) {
    const c = compileOf(id);
    const target = c?.swipe[dir];
    if (c && target) {
      if (dist < (SENS[c.sens[dir] || 3] ?? 70)) return null;
      const action = parseAction(target);
      return action ? { id, dir, action, tr: c.tr || TRMAP[dir] } : null;
    }
  }
  return null;
}

/** The keys whose values differ between two data maps, including added and removed keys. */
export function dataDiff(prev: Data, next: Data): string[] {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  return [...keys].filter((k) => prev[k] !== next[k]);
}
