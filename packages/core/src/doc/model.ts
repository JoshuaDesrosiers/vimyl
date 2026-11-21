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
  /** Address bar text on desktop screens. Missing or empty means a default from the screen name. */
  url?: string;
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
  ["Home", 'screen > @navbar + (col gap-5 px-5 pt-2 pb-32 > (col gap-1 > "Good morning, {NAME}" t-sm fg-mute + "Find your next plant" f-disp t-3xl bold lh-tight trk-tight) + (field > ico-search + "Search plants" grow type-QUERY + ico-tune fg-ink) + @chips + (cardy p-0 gap-0 clip > img-16:9 + (col gap-2 p-4 > pill "New in" + "The low-light collection" f-disp t-xl bold + lip14 t-sm fg-mute)) + (row btw vmid > "Popular" semi t-lg + "See all" t-sm semi fg-pri) + (g2 gap-3 stg > (cardy lazy p-2.5 gap-2 in-up click-"Product" hov:lift prs:shrink > img-1:1 r-xl + (col px-1 > "Monstera" semi t-sm + "Low light" t-xs fg-mute) + (row btw vmid px-1 pb-1 > "$48" bold f-disp + (sz-8 r-full bg-pri fg-onpri mid > ico-add t-sm)))*4)) + @dock hidden*HIDEDOCK'],
  ["Product", 'screen sr-back > (rel nosh > img-4:5 + (abs pin-t pin-x row btw px-5 pt-14 > (iconbtn glass click-back > ico-arrow_back) + (iconbtn glass click-toggle-SAVED > ico-favorite fg-acc solid*SAVED loop-pulse*SAVED))) + (col gap-3 p-5 pb-32 > pill "Low light" + "Monstera deliciosa" f-disp t-3xl bold lh-tight trk-tight + (row gap-1 vmid > ico-star solid fg-acc t-sm + "4.9" semi t-sm + "(2.1k reviews)" t-sm fg-mute) + lip26 t-sm fg-mute lh-loose + @stats) + (mobdock pl-5 in-up > (col > "Price" t-2xs fg-mute up trk-wide + "$48" f-disp t-xl bold) + btn grow ml-4 click-inc-CART click-"Cart" click-delay-250 "Add to cart" > ico-shopping_bag t-base)'],
  ["Cart", 'screen sr-back > @navbar + (col px-5 > "Your cart ({CART})" f-disp t-3xl bold trk-tight pb-2 + (@listrow show*CART>=1) + (@listrow show*CART>=2) + (@listrow show*CART>=3) + (@empty show*CART==0) + (col gap-3 pt-4 show*CART>=1 > (row btw vmid > "Total" fg-mute + "$132" f-disp t-2xl bold) + btn click-show-SHEET "Checkout")) + scrim in-fade show*SHEET click-hide-SHEET + (sheet in-up show*SHEET > (row btw vmid > "Pay with card" f-disp t-xl bold + (iconbtn click-hide-SHEET > ico-close)) + lip14 t-sm fg-mute + btn click-hide-SHEET click-set-CART=0 click-show-TOAST "Pay $132") + (toast in-down show*TOAST after-2500-hide-TOAST > ico-check_circle solid fg-acc + "Order placed" med grow + "Close" semi fg-acc click-hide-TOAST)'],
];

/** Builds the three sample screens (unplaced) with the given id source. */
export function sampleScreens(ids: { next(): string }, kits: Record<string, string> = {}): Omit<Screen, "x" | "y">[] {
  return SAMPLE_SCREENS.map(([name, src]) => makeScreen(ids, kits, name, "mobile", src));
}

/** The data the sample starts with. */
export const sampleData = (): Data => ({ NAME: "Sam", CART: 2, TAB: 1, SAVED: false, SHEET: false, TOAST: false, HIDEDOCK: false, QUERY: "" });

/** The Fernway plant-shop sample from the reference: Home, Product and Cart phone screens. */
export function fernwayDoc(): Doc {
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

/** The Studio screen's tree expression: one line, the parts joined with single spaces. */
const ART_SRC: string = [
  "screen rel bg-zinc-800 >",
  "(at-170,70 w-[940px] h-[620px] bg-white sh-xl clip click-set-PANEL=0 key-0-set-PANEL=0 >",
  "(abs inset dotgrid show*GRID)",
  "+ (path-blob w-[300px] h-[280px] fill-orange-200 stroke-transparent at-560,70)",
  "+ (path-swoosh w-[640px] h-[380px] sw-12 stroke-violet-500 at-150,140 draw)",
  "+ (path-loop w-[420px] h-[170px] sw-8 stroke-sky-400 at-80,380 draw)",
  "+ (path-scribble w-[260px] h-[120px] sw-2 stroke-zinc-800 at-600,400 draw)",
  "+ (path-spark sz-14 fill-amber-300 stroke-transparent at-820,60))",
  "+ (abs pin-t pin-x row btw vmid px-4 py-1.5 bg-zinc-900/90 fg-zinc-300 z-20 >",
  '(row vmid gap-4 t-sm med > "Gallery" fg-white + (atool on*PANEL==4 click-set-PANEL=4 key-s-set-PANEL=4 > ico-tune) + ico-build + ico-auto_fix_high + ico-select_all)',
  "+ (row vmid gap-1 > (atool on*PANEL==1 click-set-PANEL=1 key-b-set-PANEL=1 > ico-brush) + (atool > ico-blur_on) + (atool > ico-ink_eraser)",
  "+ (atool on*PANEL==2 click-set-PANEL=2 key-l-set-PANEL=2 > ico-layers) + (sz-7 ml-2 r-full bg-violet-500 b-2 b-white click-set-PANEL=3 key-c-set-PANEL=3)))",
  "+ (abs pin-l ml-3 mt-[220px] col vmid gap-3 p-1.5 r-2xl bg-zinc-900/90 fg-zinc-400 >",
  "(w-7 h-36 r-full bg-zinc-700 col end > h-20 r-full bg-zinc-300) + (sz-7 r-lg b b-zinc-600)",
  "+ (w-7 h-28 r-full bg-zinc-700 col end > h-12 r-full bg-zinc-400) + ico-undo + ico-redo)",
  "+ (abs pin-tr mt-14 mr-24 w-[380px] r-2xl bg-zinc-900 fg-zinc-200 sh-xl row clip in-pop z-30 hidden*PANEL!=1 >",
  '(col w-32 p-2 gap-1 bg-black/30 t-xs > (item on > "Sketching") + (item > "Inking") + (item > "Painting") + (item > "Airbrush"))',
  '+ (col grow p-2 gap-1 t-xs > (col gap-1 p-2 r-lg bg-white/10 lazy > "6B Pencil" + (path-scribble h-6 w-full sw-2))',
  '+ (col gap-1 p-2 r-lg lazy > "Studio Pen" + (path-wave h-6 w-full sw-4)) + (col gap-1 p-2 r-lg lazy > "Soft Brush" + (path-swoosh h-6 w-full sw-7 fg-zinc-500))))',
  "+ (abs pin-tr mt-14 mr-10 w-64 p-3 r-2xl bg-zinc-900 fg-zinc-200 sh-xl col gap-2 in-pop z-30 hidden*PANEL!=2 >",
  '(row btw vmid px-1 > "Layers" semi + ico-add) + (layer on lazy > (sz-10 r-md bg-white) + "Line art" grow t-sm + ico-check_box)',
  '+ (layer lazy > (sz-10 r-md bg-orange-200) + "Color" grow t-sm + ico-check_box) + (layer lazy > (sz-10 r-md bg-zinc-100) + "Paper" grow t-sm + ico-check_box))',
  "+ (abs pin-tr mt-14 mr-4 w-72 p-4 r-2xl bg-zinc-900 fg-zinc-200 sh-xl col gap-4 in-pop z-30 hidden*PANEL!=3 >",
  '(row btw vmid > "Color" semi + "Disc" t-xs fg-zinc-500) + (wheel sz-52 r-full self-c sh-lg b-4 b-zinc-900)',
  "+ (row btw > (sz-8 r-full bg-violet-500 b-2 b-white) + (sz-8 r-full bg-orange-400) + (sz-8 r-full bg-sky-400) + (sz-8 r-full bg-amber-300) + (sz-8 r-full bg-zinc-800 b b-zinc-600)))",
  "+ (abs pin-tl mt-14 ml-4 w-72 p-4 r-2xl bg-zinc-900 fg-zinc-200 sh-xl col gap-4 in-pop z-30 hidden*PANEL!=4 >",
  '(row btw vmid > "Settings" semi + "Canvas" t-xs fg-zinc-500)',
  '+ (row btw vmid > (col > "Grid overlay" t-sm + "Dots over the paper" t-xs fg-zinc-500)',
  "+ (row vmid w-10 h-6 px-0.5 r-full bg-zinc-700 bg-violet-500*GRID click-toggle-GRID > sz-5 r-full bg-white ml-auto*GRID))",
  '+ (row btw vmid > (col > "Pressure" t-sm + "Stroke width follows the pen" t-xs fg-zinc-500)',
  "+ (row vmid w-10 h-6 px-0.5 r-full bg-zinc-700 bg-violet-500*PRESSURE click-toggle-PRESSURE > sz-5 r-full bg-white ml-auto*PRESSURE))",
  '+ (col gap-2 > (row btw > "Streamline" t-sm + "62%" t-xs fg-zinc-500) + (h-1.5 r-full bg-zinc-700 > h-1.5 w-[62%] r-full bg-violet-400))',
  '+ (row btw vmid > "Canvas size" t-sm + "2732 x 2048 px" t-xs fg-zinc-500)',
  '+ (row gap-2 p-1 r-xl bg-black/30 > (item on grow t-c t-sm > "Light UI") + (item grow t-c t-sm > "Dark UI")))',
].join(" ");

/** The first-run sample: a drawing-app prototype on one desktop screen, with its own user classes and CSS. */
export function sampleDoc(): Doc {
  const ids = makeIds(1);
  const sc = { ...makeScreen(ids, {}, "Studio", "desktop", ART_SRC), url: "sketchbook.app/gallery" };
  return {
    screens: placeScreens([sc]),
    data: { PANEL: 0, GRID: false, PRESSURE: true },
    theme: "fern",
    dark: false,
    lofi: false,
    style: defaultStyle(),
    brand: {},
    assets: {},
    user: {
      pats: {
        atool: "sz-9 r-lg mid hov:bg-white/10 on:bg-white/10 on:fg-violet-300",
        item: "px-3 py-2 r-lg on:bg-violet-500 on:fg-white",
        layer: "row vmid gap-3 p-2 r-xl bg-white/5 on:bg-violet-500/80",
      },
      kits: {},
      css: ".wheel{ background:conic-gradient(red,yellow,lime,cyan,blue,magenta,red) }\n.dotgrid{ background-image:radial-gradient(#a1a1aa 1.5px,transparent 1.8px); background-size:24px 24px }",
    },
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
