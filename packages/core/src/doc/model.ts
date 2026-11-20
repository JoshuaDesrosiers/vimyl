import type { Data, Dev, Node, PathDef } from "../types";
import { makeIds } from "../ids";
import { THEMES } from "../lang/tables";
import type { Theme } from "../lang/tables";
import { makeScreen, placeScreens } from "./screens";

/** One screen of the document: a device frame placed on the canvas, with its element tree. */
export interface Screen {
  id: string;
  name: string;
  dev: Dev;
  w: number;
  h: number;
  x: number;
  y: number;
  root: Node;
}

/** The user's own vocabulary: `:def` aliases, `:def @name` kits and raw CSS text. */
export interface UserDefs {
  /** Alias name to its class list text. */
  pats: Record<string, string>;
  /** Kit name to its tree expression. */
  kits: Record<string, string>;
  /** Raw CSS source. `scopeCSS` turns it into scoped CSS and class names. */
  css: string;
}

/** Corner and button style: `round` scales radii, `btn` is the button shape, `card` and `field` are px. */
export interface DocStyle {
  round: number;
  btn: "square" | "rounded" | "pill";
  card: number;
  field: number;
}

/** The default style: round 1, pill buttons, 20px cards, 12px fields. */
export const defaultStyle = (): DocStyle => ({ round: 1, btn: "pill", card: 20, field: 12 });

/** Everything that is saved: screens, data, look, user vocabulary, paths and the id counter. */
export interface Doc {
  screens: Screen[];
  data: Data;
  theme: string;
  dark: boolean;
  lofi: boolean;
  style: DocStyle;
  /** Per-theme overrides: full copies of a theme, made when the user first edits it. */
  brand: Record<string, Theme>;
  /** Image data URLs by name, for `src-name`. */
  assets: Record<string, string>;
  user: UserDefs;
  paths: Record<string, PathDef>;
  /** The last node id handed out. `makeIds(uid + 1)` continues the count. */
  uid: number;
}

/** The element state the editor previews. */
export type ElState = "idle" | "hov" | "prs" | "on";

/** The bar modes that edit the tree, plus the command line. */
export type BarMode = "edit" | "child" | "sib" | "before" | "cmd";

/** One recorded macro step: a normal-mode key, or a bar commit. */
export type MacroStep =
  | { key: string; ctrl: boolean; shift: boolean; alt: boolean }
  | { commit: { mode: BarMode; text: string; next: "child" | "sib" | null } }
  | { cancel: true };

/** The last repeatable change, replayed by `.`. */
export type LastChange =
  | { k: "diff"; add: string[]; rm: string[] }
  | { k: "x" }
  | { k: "del" }
  | { k: "child" | "sib" | "before"; src: string };

/** Vim-style key machine state. */
export interface VimState {
  /** Digits typed so far, such as "3". */
  count: string;
  /** The prefix key waiting for its second key: one of `d y c g z q @`, or "". */
  pending: string;
  /** The macro being recorded, or null. */
  rec: { reg: string; steps: MacroStep[] } | null;
  macros: Record<string, MacroStep[]>;
  lastReg: string;
}

/** The whole editor: the document plus selection, history and key state. */
export interface EditorState {
  doc: Doc;
  sel: string | null;
  multi: string[];
  state: ElState;
  /** Undo snapshots of `doc.screens`, newest last, at most 80. */
  undo: Screen[][];
  redo: Screen[][];
  /** Copied nodes (never mutated; they are cloned and re-id'd when pasted). */
  yank: Node[] | null;
  last: LastChange | null;
  vim: VimState;
}

/** An instruction for the studio, which does the side effects. */
export type Effect =
  | { kind: "fit" }
  | { kind: "center" }
  | { kind: "play" }
  | { kind: "save" }
  /** The document was reset to the sample, so the studio should forget its browser save. */
  | { kind: "reset" }
  | { kind: "run"; screenId: string | null }
  | { kind: "draw"; name: string }
  | { kind: "openBar"; mode: BarMode; seed?: string; clear?: boolean }
  | { kind: "focusCheat" };

/** A line for the studio's log. */
export interface Log {
  text: string;
  tone: "ok" | "err" | "info";
}

/** The result of every operation. `state` is a new value; the input state is never mutated. */
export interface Step {
  state: EditorState;
  logs: Log[];
  effects: Effect[];
  ok: boolean;
}

/** Where a node sits in the document. */
export interface Found {
  node: Node;
  parent: Node | null;
  index: number;
  screen: Screen;
  depth: number;
}

/** Deep copy of plain data. */
export const clone = <T>(o: T): T => structuredClone(o);

/** Visits every node in document order. */
export function walk(
  doc: Pick<Doc, "screens">,
  fn: (node: Node, parent: Node | null, index: number, screen: Screen, depth: number) => void,
): void {
  for (const sc of doc.screens) {
    const go = (n: Node, p: Node | null, i: number, d: number): void => {
      fn(n, p, i, sc, d);
      n.k.forEach((c, j) => go(c, n, j, d + 1));
    };
    go(sc.root, null, 0, 0);
  }
}

/** Finds a node by id, or null. */
export function find(doc: Pick<Doc, "screens">, id: string | null): Found | null {
  if (!id) return null;
  let r: Found | null = null;
  walk(doc, (node, parent, index, screen, depth) => {
    if (!r && node.id === id) r = { node, parent, index, screen, depth };
  });
  return r;
}

/** Gives a node and all its descendants fresh ids. Mutates and returns `n`. */
export function reid(n: Node, ids: { next(): string }): Node {
  n.id = ids.next();
  n.k.forEach((c) => reid(c, ids));
  return n;
}

/** The theme in use: the brand override, else the built-in theme, else Fern. */
export const activeTheme = (doc: Pick<Doc, "theme" | "brand">): Theme =>
  doc.brand[doc.theme] ?? THEMES[doc.theme] ?? (THEMES["fern"] as Theme);

/** The sample screens' tree expressions, ported from the reference `sampleScreens`. */
const SAMPLE_SCREENS: readonly (readonly [string, string])[] = [
  ["Home", 'screen > @navbar + (col gap-5 px-5 pt-2 pb-32 > (col gap-1 > "Good morning, {NAME}" t-sm fg-mute + "Find your next plant" f-disp t-3xl bold lh-tight trk-tight) + @search + @chips + (cardy p-0 gap-0 clip > img-16:9 + (col gap-2 p-4 > pill "New in" + "The low-light collection" f-disp t-xl bold + lip14 t-sm fg-mute)) + (row btw vmid > "Popular" semi t-lg + "See all" t-sm semi fg-pri) + (g2 gap-3 stg > (cardy p-2.5 gap-2 in-up click-"Product" hov:lift prs:shrink > img-1:1 r-xl + (col px-1 > "Monstera" semi t-sm + "Low light" t-xs fg-mute) + (row btw vmid px-1 pb-1 > "$48" bold f-disp + (sz-8 r-full bg-pri fg-onpri mid > ico-add t-sm)))*4)) + @dock hidden*HIDEDOCK'],
  ["Product", 'screen sr-back > (rel nosh > img-4:5 + (abs pin-t pin-x row btw px-5 pt-14 > (iconbtn glass click-back > ico-arrow_back) + (iconbtn glass click-toggle-SAVED > ico-favorite fg-acc solid*SAVED loop-pulse*SAVED))) + (col gap-3 p-5 pb-32 > pill "Low light" + "Monstera deliciosa" f-disp t-3xl bold lh-tight trk-tight + (row gap-1 vmid > ico-star solid fg-acc t-sm + "4.9" semi t-sm + "(2.1k reviews)" t-sm fg-mute) + lip26 t-sm fg-mute lh-loose + @stats) + (mobdock pl-5 in-up > (col > "Price" t-2xs fg-mute up trk-wide + "$48" f-disp t-xl bold) + btn grow ml-4 click-inc-CART click-"Cart" click-delay-250 "Add to cart" > ico-shopping_bag t-base)'],
  ["Cart", 'screen sr-back > @navbar + (col px-5 > "Your cart ({CART})" f-disp t-3xl bold trk-tight pb-2 + (@listrow show*CART>=1) + (@listrow show*CART>=2) + (@listrow show*CART>=3) + (@empty show*CART==0) + (col gap-3 pt-4 show*CART>=1 > (row btw vmid > "Total" fg-mute + "$132" f-disp t-2xl bold) + btn click-show-SHEET "Checkout")) + scrim in-fade show*SHEET click-hide-SHEET + (sheet in-up show*SHEET > (row btw vmid > "Pay with card" f-disp t-xl bold + (iconbtn click-hide-SHEET > ico-close)) + lip14 t-sm fg-mute + btn click-hide-SHEET click-set-CART=0 click-show-TOAST "Pay $132") + (toast in-down show*TOAST > ico-check_circle solid fg-acc + "Order placed" med grow + "Close" semi fg-acc click-hide-TOAST)'],
];

/** Builds the three sample screens (unplaced) with the given id source. */
export function sampleScreens(ids: { next(): string }, kits: Record<string, string> = {}): Omit<Screen, "x" | "y">[] {
  return SAMPLE_SCREENS.map(([name, src]) => makeScreen(ids, kits, name, "mobile", src));
}

/** The data the sample starts with. */
export const sampleData = (): Data => ({ NAME: "Sam", CART: 2, TAB: 1, SAVED: false, SHEET: false, TOAST: false, HIDEDOCK: false });

/** The reference sample: Home, Product and Cart phone screens. */
export function sampleDoc(): Doc {
  const ids = makeIds(1);
  return {
    screens: placeScreens(sampleScreens(ids)),
    data: sampleData(),
    theme: "fern",
    dark: false,
    lofi: false,
    style: defaultStyle(),
    brand: {},
    assets: {},
    user: { pats: {}, kits: {}, css: "" },
    paths: {},
    uid: ids.peek(),
  };
}

/** The reference's initial selection: the first screen's `mobdock`, else its root. */
export function defaultSel(doc: Doc): string | null {
  const root = doc.screens[0]?.root;
  if (!root) return null;
  return (root.k.find((n) => n.t.includes("mobdock")) ?? root).id;
}

/** A fresh editor state around a document. */
export function newState(doc: Doc = sampleDoc()): EditorState {
  return {
    doc,
    sel: defaultSel(doc),
    multi: [],
    state: "idle",
    undo: [],
    redo: [],
    yank: null,
    last: null,
    vim: { count: "", pending: "", rec: null, macros: {}, lastReg: "" },
  };
}

/**
 * A working copy of the state that operations may mutate freely.
 * The document is deep-copied; undo snapshots and the yank are immutable values and are shared.
 */
export function draft(s: EditorState): EditorState {
  return {
    ...s,
    doc: clone(s.doc),
    multi: [...s.multi],
    undo: [...s.undo],
    redo: [...s.redo],
    last: s.last ? clone(s.last) : null,
    vim: {
      ...s.vim,
      rec: s.vim.rec ? { reg: s.vim.rec.reg, steps: [...s.vim.rec.steps] } : null,
      macros: { ...s.vim.macros },
    },
  };
}

/** A successful step. */
export const okStep = (state: EditorState, logs: Log[] = [], effects: Effect[] = []): Step => ({
  state,
  logs,
  effects,
  ok: true,
});

/** A failed step: the state is returned unchanged and one error line is logged. */
export const failStep = (state: EditorState, text: string): Step => ({
  state,
  logs: [{ text, tone: "err" }],
  effects: [],
  ok: false,
});

/** Log line constructors. */
export const logOk = (text: string): Log => ({ text, tone: "ok" });
export const logErr = (text: string): Log => ({ text, tone: "err" });
export const logInfo = (text: string): Log => ({ text, tone: "info" });

/** The id source for a working state. Call `commitIds` when done so the counter is saved. */
export const idsOf = (s: EditorState): ReturnType<typeof makeIds> => makeIds(s.doc.uid + 1);
/** Saves the id counter back into the document. */
export const commitIds = (s: EditorState, ids: ReturnType<typeof makeIds>): void => {
  s.doc.uid = ids.peek();
};
