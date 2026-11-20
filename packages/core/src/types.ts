/** Screen device type. */
export type Dev = "mobile" | "tablet" | "desktop" | "canvas";

/** The flat data map that conditions and `{KEY}` text read from. */
export type Data = Record<string, string | number | boolean>;

/** A stroke path: SVG path data plus its view box. */
export interface PathDef {
  d: string;
  vb: string;
}

/** One element of a screen tree. `t` is its classes, `k` its children, `css` raw per-element CSS. */
export interface Node {
  id: string;
  t: string[];
  k: Node[];
  css?: string;
}

/** What the language needs to know about the document. */
export interface Env {
  ids: { next(): string };
  /** User kits (name to expression). */
  kits: Record<string, string>;
  /** User class names (`:def` and raw-CSS classes). */
  user: ReadonlySet<string>;
  /** `:def` aliases, which expand like `PAT`. */
  userPats: Record<string, string[]>;
  /** User paths that override the built-in `PATHS`. */
  paths: Record<string, PathDef>;
  /** Named image assets, for `src-name`. */
  assets?: Record<string, string>;
  /** Role names `bg-`, `fg-` and `b-` accept (the active theme's palette keys). Falls back to `ROLE`. */
  roles?: ReadonlySet<string>;
  /** Screens, used to validate `click-Screen` and `sl-Screen`. */
  screens: readonly { name: string }[];
}

/** The full context a node is compiled in. */
export interface Ctx extends Env {
  dark: boolean;
  lofi: boolean;
  dev: Dev;
  w: number;
  data: Data;
  style: { round: number };
}

/** What an element shows. */
export type Content =
  | { kind: "text"; text: string }
  | { kind: "lorem"; n: number; heading: boolean }
  | { kind: "img" }
  | { kind: "ico"; name: string }
  | { kind: "path"; d: string; vb: string };

/** CSS declarations, property to value. */
export type Decls = Record<string, string>;

export type SwipeKey = "sl" | "sr" | "su" | "sd";

/** What fires an event class such as `hover-show-TIP`. */
export type EventOn = "focus" | "focuslost" | "hover" | "hoverlost" | "hold" | "dbl" | "seen" | "after" | "every" | "key";

/** One event token: the trigger, its action text, and the delay or key the trigger needs. */
export interface CompiledEvent {
  on: EventOn;
  act: string;
  ms?: number;
  key?: string;
}

/** The result of compiling one node's classes. */
export interface Compiled {
  base: Decls;
  hov: Decls;
  prs: Decls;
  foc: Decls;
  on: Decls;
  content: Content | null;
  src?: string;
  anim: string | null;
  loop: string | null;
  /** Base wait in ms of the lazy skeleton, or null when the element is not lazy. */
  lazy: number | null;
  stg: boolean;
  isOn: boolean;
  solid: boolean;
  grab: boolean;
  pdraw: boolean;
  click: string[];
  delay: number;
  swipe: Partial<Record<SwipeKey, string>>;
  sens: Partial<Record<SwipeKey, number>>;
  tr: string | null;
  /** Event tokens in token order. */
  events: CompiledEvent[];
  /** Data key the element's text is bound to (`type-KEY`), or null. */
  bind: string | null;
  userClasses: string[];
  unknown: string[];
  /** Google Font names requested with `f-[Name]`. */
  fonts?: string[];
}

/** Class categories used to group the editor's class list. */
export type Category =
  | "layout"
  | "space"
  | "type"
  | "color"
  | "motion"
  | "content"
  | "act"
  | "data"
  | "kit"
  | "pat";
