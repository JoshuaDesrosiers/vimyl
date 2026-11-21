export type {
  Category,
  Compiled,
  CompiledEvent,
  Content,
  Ctx,
  Data,
  Decls,
  Dev,
  Env,
  EventOn,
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
/** The parsed actions of an element's events for one trigger, in token order. */
export { eventActions } from "./data/run";
/** Maps a `KeyboardEvent.key` to a `key-` token name, or null. */
export { keyName } from "./data/run";
/** Returns a run with `data[key]` set to the typed text. */
export { bindText } from "./data/run";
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

export type {
  BarMode,
  Doc,
  DocStyle,
  EditorState,
  Effect,
  ElState,
  Found,
  LastChange,
  Log,
  MacroStep,
  Screen,
  Step,
  UserDefs,
  VimState,
} from "./doc/model";
export type { Placeable } from "./doc/screens";
export type { Pt, Stroke } from "./doc/paths";
export type { SavedDoc } from "./doc/persist";
export type { KeyEvent } from "./cmd/keys";
export type { Span, Suggestion, Suggestions } from "./cmd/suggest";

/** The theme in use: the brand override, else the built-in theme. */
export { activeTheme } from "./doc/model";
/** The default corner style: round 1, pill buttons, 20px cards, 12px fields. */
export { defaultStyle } from "./doc/model";
/** The first-run sample document: the Studio drawing app on one desktop screen. */
export { sampleDoc } from "./doc/model";
/** The Fernway plant-shop sample (Home, Product and Cart phone screens), for tests and `:e! fernway`. */
export { fernwayDoc } from "./doc/model";
/** A fresh editor state around a document (the sample by default). */
export { newState } from "./doc/model";
/** Finds a node by id: `{ node, parent, index, screen, depth }` or null. */
export { find } from "./doc/model";
/** Visits every node in document order. */
export { walk } from "./doc/model";
/** Gives a node and its descendants fresh ids. */
export { reid } from "./doc/model";

/** Steps back one change. */
export { undo } from "./doc/history";
/** Steps forward after an undo. */
export { redo } from "./doc/history";

/** The device type for a screen width. */
export { devFor } from "./doc/screens";
/** Adds a screen of a device kind to the right of the others. */
export { newScreen } from "./doc/screens";
/** Resizes a screen from a drag handle and sets its device type. */
export { resizeScreen } from "./doc/screens";
/** Moves a screen on the canvas. */
export { moveScreen } from "./doc/screens";
/** Deletes a screen, never the last one. */
export { dropScreen } from "./doc/screens";
/** Places screens that have no position to the right of the others. */
export { placeScreens } from "./doc/screens";
/** Shifts screens so the top-left one sits at 40,40. */
export { normScreens } from "./doc/screens";
/** The starting tree for each new screen kind. */
export { NEWSRC } from "./doc/screens";
/** The screen the selection is on, else the first screen. */
export { screenOf } from "./doc/screens";

/** Builds and inserts a tree expression inside, after or before the selection. */
export { insert } from "./doc/tree";
/** Wraps the selection in a new box. */
export { wrap } from "./doc/tree";
/** Duplicates the selection N times. */
export { dupN } from "./doc/tree";
/** Deletes N elements (or the screen, at a root). */
export { delN } from "./doc/tree";
/** Copies N elements. */
export { yank } from "./doc/tree";
/** Pastes the copy after or inside the selection. */
export { paste } from "./doc/tree";
/** Drops the last class N times. */
export { dropLast } from "./doc/tree";
/** Repeats the last change N times. */
export { repeat } from "./doc/tree";
/** Moves the selection (or the element, with `move`) in a direction. */
export { nav } from "./doc/tree";
/** Moves an element, with its subtree, before, after or inside another. */
export { moveNode } from "./doc/tree";
/** Adds and removes classes on a node (mutating it); `rm` entries ending in `*` remove by prefix. */
export { applyDiff } from "./doc/tree";

/** The ids of elements that carry every class in a query. */
export { matchSel } from "./doc/select";
/** The elements commands act on: the multi-selection or the selection. */
export { targets } from "./doc/select";

/** Scopes user CSS and lists the class names it defines. */
export { scopeCSS } from "./doc/user";
/** Writes a node as a tree expression. */
export { serNode } from "./doc/user";
/** The language `Env` for a document. */
export { env } from "./doc/user";
/** Adds a user alias or kit. */
export { defUser } from "./doc/user";
/** Removes a user alias or kit. */
export { undefUser } from "./doc/user";
/** Bundles the selection's style classes into an alias. */
export { mk } from "./doc/user";
/** Saves the selection as a user kit. */
export { kitFrom } from "./doc/user";

/** Ramer-Douglas-Peucker line simplification. */
export { rdp } from "./doc/paths";
/** Smooth path data through points. */
export { smoothD } from "./doc/paths";
/** Turns a freehand stroke into a path with its box. */
export { pathFromPoints } from "./doc/paths";

/** Turns a document into saved JSON. */
export { serialize } from "./doc/persist";
/** Reads saved JSON, including the reference's older save. */
export { deserialize } from "./doc/persist";

/** Switches theme and, for themes with a mode, light or dark. */
export { setTheme } from "./doc/edit";
/** Sets one role color in the active theme. */
export { setRoleColor } from "./doc/edit";
/** Adds a color role to every theme. */
export { addRole } from "./doc/edit";
/** Removes a color role you added. */
export { removeRole } from "./doc/edit";
/** Sets the heading, paragraph or button font of the active theme. */
export { setFont } from "./doc/edit";
/** Changes the corner style. */
export { setStyle } from "./doc/edit";
/** A free image name from a base name. */
export { uniqueName } from "./doc/edit";
/** Adds an image under a unique name; the step carries the name. */
export { addAsset } from "./doc/edit";
/** Removes an image. */
export { removeAsset } from "./doc/edit";
/** Puts `src-name` on elements, replacing any `src-` class. */
export { applyImage } from "./doc/edit";
/** Puts a color class on elements, replacing classes that set the same property. */
export { applyColor } from "./doc/edit";
/** Removes the class at an index. */
export { removeClassAt } from "./doc/edit";
/** Sets an element's own CSS; empty removes it. */
export { setNodeCss } from "./doc/edit";
/** Sets the document's raw CSS. */
export { setUserCss } from "./doc/edit";
/** Sets a data value. */
export { setData } from "./doc/edit";
/** Deletes a data value. */
export { deleteData } from "./doc/edit";
/** Renames a screen; empty or unchanged names do nothing. */
export { renameScreen } from "./doc/edit";
/** Sets or clears a screen's address bar text. */
export { setUrl } from "./doc/edit";
/** Puts a screen back to its device preset size. */
export { resetScreenSize } from "./doc/edit";
/** Replaces an element's `at-X,Y` class. */
export { setAt } from "./doc/edit";
/** Saves a drawn stroke as a path and adds a node that uses it. */
export { addDrawnPath } from "./doc/edit";
/** A short layer-list label for an element. */
export { nameOf } from "./doc/naming";
/** The layer-list icon for an element. */
export { iconOf } from "./doc/naming";
/** The icon for a device type. */
export { devIco } from "./doc/naming";
/** The widest breakpoint a width reaches, or `base`. */
export { bpOf } from "./doc/naming";

/** Applies a typed bar line: edit, child, sibling, before or command. */
export { commitBar } from "./cmd/bar";
/** Esc in the bar; records the cancel while a macro is recording. */
export { cancelBar } from "./cmd/bar";
/** The live preview of a bar line, with no history. */
export { previewBar } from "./cmd/bar";
/** Splits tokens at the first top-level `>`. */
export { topSplit } from "./cmd/bar";
/** Splits tokens into classes to add and to remove. */
export { splitDiff } from "./cmd/bar";
/** Runs a `|` pipeline of commands. */
export { runPipeline } from "./cmd/commands";
/** Runs one command. */
export { runCmd } from "./cmd/commands";
/** The command help list. */
export { CMDS } from "./cmd/commands";
/** Handles one normal-mode key. */
export { normalKey } from "./cmd/keys";

/** The suggestion groups: `VOCAB` plus "Yours" and "Paths". */
export { vocabFor } from "./cmd/suggest";
/** The word under the cursor in the bar. */
export { tokenAt } from "./cmd/suggest";
/** Completions for the bar text at the cursor, at most 8. */
export { suggest } from "./cmd/suggest";
/** The highlighted spans of the bar text. */
export { paint } from "./cmd/suggest";

/** Escapes `& < > "` for HTML. */
export { esc } from "./render/escape";
/** Theme variables (`--c-*`, `--f-*`, `--r-*`) and the fonts to load. */
export { themeVars, fontOf } from "./render/theme-vars";
/** The device chrome markup. */
export { chrome } from "./render/chrome";
export type { NodeOpts, Acc } from "./render/node";
/** Renders one node and its children, collecting CSS, hidden ids and fonts. */
export { renderNode } from "./render/node";
export type { RenderOpts, Rendered } from "./render/screen";
/** Renders a screen to `{ html, css, hidden, fonts }`. */
export { renderScreen } from "./render/screen";
/** The document's raw CSS, scoped and ready for a style element. */
export { renderUserCSS } from "./render/screen";
/** The canvas stylesheet copied from the mockup. */
export { BASE_CSS } from "./render/base.css";
