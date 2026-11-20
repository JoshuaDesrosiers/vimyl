import type { Dev, Node } from "../types";
import { build } from "../lang/build";
import { clamp, has } from "../lang/num";
import { DEVS, KITS } from "../lang/tables";
import { pushUndo } from "./history";
import type { EditorState, Screen, Step } from "./model";
import { draft, failStep, find, idsOf, commitIds, logOk, okStep } from "./model";

/** A screen that may not have a position yet (older saves, or a screen just made). */
export type Placeable = Omit<Screen, "x" | "y"> & { x?: number | undefined; y?: number | undefined };

/** The device type for a screen width: mobile under 600, tablet under 1024, otherwise desktop. */
export const devFor = (w: number): Dev => (w < 600 ? "mobile" : w < 1024 ? "tablet" : "desktop");

/** The `DEVS` key for a device type or preset name. Anything unknown is the phone. */
export const devKey = (d: string): string => (d === "mobile" ? "phone" : has(DEVS, d) ? d : "phone");

const CANVAS_ITEMS = (KITS["canvas"] ?? "").replace(/^board h-120 > /, "");

/** The tree each new screen starts with, by `DEVS` key (reference `NEWSRC`, v4 values). */
export const NEWSRC: Readonly<Record<string, string>> = Object.freeze({
  phone: "screen > @navbar + (col gap-4 px-5 pb-32 > lih3 t-3xl + lip20 fg-mute) + @dock",
  tablet: "screen > @nav + @section + @features + @footer",
  desktop: "screen > @nav + @section + @features + @footer",
  canvas: "screen rel dots > " + CANVAS_ITEMS,
});

/** Builds a screen (without a position). The screen id is taken before the node ids, as in the reference. */
export function makeScreen(
  ids: { next(): string },
  kits: Record<string, string>,
  name: string,
  dev: string,
  src: string,
): Omit<Screen, "x" | "y"> {
  const P = DEVS[devKey(dev)] ?? DEVS["phone"]!;
  const id = ids.next();
  const root: Node = build(src, { ids, kits })[0] ?? { id: ids.next(), t: ["screen"], k: [] };
  return { id, name, dev: P.dev, w: P.w, h: P.h, root };
}

/** Gives every screen without a position one: to the right of the others, at y 40, 96px apart. Returns new screens. */
export function placeScreens(list: readonly Placeable[]): Screen[] {
  let right = 40;
  for (const sc of list) if (sc.x != null) right = Math.max(right, sc.x + sc.w + 96);
  return list.map((sc) => {
    if (sc.x != null && sc.y != null) return { ...sc, x: sc.x, y: sc.y };
    const x = sc.x ?? right;
    const placed = { ...sc, x, y: sc.y ?? 40 };
    if (sc.x == null) right += sc.w + 96;
    return placed;
  });
}

/** Shifts all screens so the top-left one sits at 40,40. Returns new screens. */
export function normScreens(screens: readonly Screen[]): Screen[] {
  if (!screens.length) return [];
  const mx = Math.min(...screens.map((s) => s.x)) - 40;
  const my = Math.min(...screens.map((s) => s.y)) - 40;
  return screens.map((s) => ({ ...s, x: s.x - mx, y: s.y - my }));
}

/** The screen the selection is on, else the first screen. */
export function screenOf(s: Pick<EditorState, "doc" | "sel">): Screen | null {
  const f = find(s.doc, s.sel);
  return f ? f.screen : (s.doc.screens[0] ?? null);
}

/** Adds a screen of kind `phone`, `mobile`, `tablet`, `desktop` or `canvas`, to the right of the others. */
export function newScreen(state: EditorState, kind: string, name?: string): Step {
  let k = (kind || "phone").toLowerCase();
  if (k === "mobile") k = "phone";
  const P = has(DEVS, k) ? DEVS[k] : undefined;
  if (!P) return failStep(state, "try :new phone, :new tablet, :new desktop or :new canvas");
  const s = draft(state);
  pushUndo(s);
  const ids = idsOf(s);
  const nm = (name ?? "").replace(/^"|"$/g, "") || P.label + " " + (s.doc.screens.length + 1);
  const sc = makeScreen(ids, s.doc.user.kits, nm, P.dev, NEWSRC[k] ?? "");
  commitIds(s, ids);
  s.doc.screens = placeScreens([...s.doc.screens, sc]);
  s.sel = sc.root.id;
  s.multi = [];
  return okStep(s, [logOk(`added ${nm}`)], [{ kind: "fit" }]);
}

/** Resizes a screen (a drag on its handle). Width clamps to 200 to 3000, height to 200 to 4000, both rounded to even. Sets the device type unless it is a canvas. */
export function resizeScreen(state: EditorState, id: string, w: number, h: number): Step {
  if (!state.doc.screens.some((x) => x.id === id)) return failStep(state, "no such screen");
  const s = draft(state);
  pushUndo(s);
  const sc = s.doc.screens.find((x) => x.id === id) as Screen;
  sc.w = Math.round(clamp(w, 200, 3000) / 2) * 2;
  sc.h = Math.round(clamp(h, 200, 4000) / 2) * 2;
  if (sc.dev !== "canvas") sc.dev = devFor(sc.w);
  return okStep(s, [logOk(`${sc.name} is now ${sc.w}×${sc.h}`)]);
}

/** Moves a screen on the canvas, snapping to 8px. */
export function moveScreen(state: EditorState, id: string, x: number, y: number): Step {
  if (!state.doc.screens.some((v) => v.id === id)) return failStep(state, "no such screen");
  const s = draft(state);
  pushUndo(s);
  const sc = s.doc.screens.find((v) => v.id === id) as Screen;
  sc.x = Math.round(x / 8) * 8;
  sc.y = Math.round(y / 8) * 8;
  s.doc.screens = normScreens(s.doc.screens);
  return okStep(s);
}

/** Deletes a screen. The last screen can't be deleted. */
export function dropScreen(state: EditorState, id: string): Step {
  if (state.doc.screens.length < 2) return failStep(state, "keep at least one screen");
  const i = state.doc.screens.findIndex((x) => x.id === id);
  if (i < 0) return failStep(state, "no such screen");
  const s = draft(state);
  pushUndo(s);
  const [gone] = s.doc.screens.splice(i, 1);
  const next = s.doc.screens[i] ?? s.doc.screens[i - 1];
  s.sel = next ? next.root.id : null;
  s.multi = [];
  return okStep(s, [logOk(`deleted ${gone?.name ?? ""} · u brings it back`)]);
}
