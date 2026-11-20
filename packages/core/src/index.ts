export type {
  Category,
  Compiled,
  Content,
  Ctx,
  Data,
  Decls,
  Dev,
  Env,
  Node,
  PathDef,
  SwipeKey,
} from "./types";
export type { Item } from "./lang/parse";
export type { BuildEnv } from "./lang/build";
export type { UtilCtx } from "./lang/util";
export type { DevPreset, RolePalette, Theme, VocabGroup } from "./lang/tables";

/** Makes a node id source: "e1", "e2", ... */
export { makeIds } from "./ids";

/** Splits a source line into tokens, exactly as the reference lexer does. */
export { lex } from "./lang/lex";
/** Parses tokens into items: `>` child, `+` sibling, `^` climb, `( … )*N` group. */
export { parse } from "./lang/parse";
/** Builds nodes from a tree expression, with the 400-node budget and depth 10. */
export { build } from "./lang/build";

/** Turns one utility token into CSS declarations, or null. */
export { util } from "./lang/util";
/** Resolves a Tailwind color token to a CSS property and color. */
export { twColor } from "./lang/colors";

/** Compiles a node's classes into declarations, content and interaction metadata. */
export { compile } from "./lang/compile";
/** Applies one token to a compiled record; true when the token means something. */
export { applyTok } from "./lang/compile";
/** Makes an empty compiled record. */
export { newCompiled } from "./lang/compile";
/** Finds a screen by 1-based number, name or slug. */
export { screenBy } from "./lang/compile";

/** True when a token means something: it compiles, is `*N`, is a known kit, or is a user class. */
export { valid } from "./lang/validate";
/** Removes leading variant prefixes such as `md:` and `hov:`. */
export { strip } from "./lang/validate";
/** The editor category of a token. */
export { catOf } from "./lang/validate";

/** Deterministic lorem text from a seed. */
export { lorem } from "./lang/lorem";
/** Deterministic string hash used by `lorem`. */
export { hash } from "./lang/lorem";

/** Truthiness of a data value. */
export { truthy } from "./data/cond";
/** Parses `true`, `false`, numbers and strings. */
export { parseVal } from "./data/cond";
/** Evaluates a condition (`KEY`, `!KEY`, `KEY>=3`, ...) against the data map. */
export { evalCond } from "./data/cond";
/** Replaces `{KEY}` in text with data values. */
export { interp } from "./data/cond";

export type { Action, ActResult } from "./data/actions";
export type { CompileOf, RunState } from "./data/run";
/** Parses a click or swipe action such as `toggle-MENU`, `set-K=v`, `back` or a screen name. */
export { parseAction } from "./data/actions";
/** Applies an action to a run state and returns the new state, a log line and an ok flag. */
export { applyAction } from "./data/actions";
/** Finds a screen by exact name, case-insensitive name or slug (run-time lookup; `screenBy` is the language-level one). */
export { screenBy as findScreen } from "./data/run";
/** Starts a run on a screen, copying the document data. */
export { startRun } from "./data/run";
/** Resolves a tap to the nearest element in the chain that has click actions. */
export { resolveTap } from "./data/run";
/** Resolves a drag to a swipe action, honouring the 12px dead zone and the sensitivity threshold. */
export { resolveSwipe } from "./data/run";
/** The keys whose values differ between two data maps. */
export { dataDiff } from "./data/run";
/** Default transition per swipe direction. */
export { TRMAP } from "./data/run";
/** Swipe distance thresholds by sensitivity. */
export { SENS } from "./data/run";
/** The 12 brand themes. */
export { THEMES } from "./lang/tables";
/** Lo-fi grayscale role palettes. */
export { LOFI } from "./lang/tables";
/** The role names `bg-pri`-style classes accept. */
export { ROLE } from "./lang/tables";
/** Patterns: one word standing for several classes. */
export { PAT } from "./lang/tables";
/** Kits: one `@name` standing for a tree expression. */
export { KITS } from "./lang/tables";
/** Font sizes in px. */
export { TS } from "./lang/tables";
/** Radius steps. */
export { RAD } from "./lang/tables";
/** Shadow steps. */
export { SHD } from "./lang/tables";
/** Line heights. */
export { LH } from "./lang/tables";
/** Letter spacings. */
export { TRK } from "./lang/tables";
/** The lo-fi shadow ring. */
export { LOFISH } from "./lang/tables";
/** Fixed utilities. */
export { FIX } from "./lang/tables";
/** Tailwind palettes, shade to hex. */
export { TWC } from "./lang/tables";
/** Tailwind shade steps. */
export { TWSH } from "./lang/tables";
/** Tailwind color prefix to CSS property. */
export { TWPROP } from "./lang/tables";
/** Matches a Tailwind color token. */
export { TWRX } from "./lang/tables";
/** Breakpoints in px. */
export { BP } from "./lang/tables";
/** Screen device presets. */
export { DEVS } from "./lang/tables";
/** Built-in stroke paths. */
export { PATHS } from "./lang/tables";
/** Grouped class suggestions with descriptions. */
export { VOCAB } from "./lang/tables";
