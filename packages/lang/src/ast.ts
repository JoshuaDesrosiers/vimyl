/**
 * AST for Griddle Markup (.grd).
 *
 * Every AST node type is a discriminated union member with a `kind` field and a `Node`
 * suffix. Each node carries a `span` that points at its primary identifier (declaration
 * name, node id or component type) and leading `comments` where the format preserves them.
 * Spans are ignored by equality in round-trip tests (see `stripSpans`).
 *
 * Comments are never dropped. A comment is a leading comment (`comments`) of the next item
 * that can hold one: declaration, node, component, or list item such as a palette entry,
 * view model prop, component field, track, state, transition or `initial` line. Comments
 * before a block's closing `}` are `trailingComments` of that block. Comments that sit in
 * the middle of an item (for example between sprite rows) move to the nearest following
 * comment slot, so their text is kept but their position can shift.
 */
import type { Span } from "./diagnostics";

// ---------------------------------------------------------------- values

/**
 * A literal value in a component field, timeline key or view model default.
 *
 * @example
 * const v: Value = { t: "vec", x: 10, y: 42 };
 */
export type Value =
  | { t: "num"; v: number }
  | { t: "bool"; v: boolean }
  | { t: "ident"; v: string }
  | { t: "str"; v: string }
  | { t: "vec"; x: number; y: number }
  | { t: "list"; items: Value[] };

// ---------------------------------------------------------------- expressions

/** Binary operators, from loosest to tightest binding group: or, and, comparison, additive, multiplicative. */
export type BinaryOp = "or" | "and" | "==" | "!=" | "<" | "<=" | ">" | ">=" | "+" | "-" | "*" | "/" | "%";

/** A numeric literal inside an expression. Negative literals are folded by the parser. */
export interface NumberExprNode {
  kind: "num";
  value: number;
  span: Span;
}

/** `true` or `false`. */
export interface BoolExprNode {
  kind: "bool";
  value: boolean;
  span: Span;
}

/** A plain string literal (no interpolation). */
export interface StringExprNode {
  kind: "str";
  value: string;
  span: Span;
}

/** A `ViewModel.prop` path. */
export interface PathExprNode {
  kind: "path";
  segments: string[];
  span: Span;
}

/** `not x` or `-x`. */
export interface UnaryExprNode {
  kind: "unary";
  op: "not" | "-";
  operand: Expr;
  span: Span;
}

/** `left op right`. Parentheses are not kept; the printer re-derives them from precedence. */
export interface BinaryExprNode {
  kind: "binary";
  op: BinaryOp;
  left: Expr;
  right: Expr;
  span: Span;
}

/** One piece of a template string: literal text or an interpolated `{Path.prop}`. */
export type TemplatePart = { kind: "text"; value: string } | { kind: "path"; path: PathExprNode };

/** A string with at least one `{Path.prop}` interpolation, such as `"SCORE {Player.score}"`. */
export interface TemplateExprNode {
  kind: "template";
  parts: TemplatePart[];
  span: Span;
}

/** An expression. No calls. */
export type Expr =
  | NumberExprNode
  | BoolExprNode
  | StringExprNode
  | PathExprNode
  | UnaryExprNode
  | BinaryExprNode
  | TemplateExprNode;

// ---------------------------------------------------------------- components and scene nodes

/** One `key: value` entry inside a component block. */
export interface ComponentFieldNode {
  kind: "field";
  key: string;
  value: Value;
  /** The key identifier. */
  span: Span;
  /** The value, for precise type-mismatch diagnostics. */
  valueSpan: Span;
  /** Comments on the lines above the field. */
  comments: string[];
}

/**
 * A component block: `PlayerController disabled { speed: 60 }`.
 *
 * @example
 * const c: ComponentNode = { kind: "component", type: "RigidBody", disabled: false, fields: [], span, comments: [] };
 */
export interface ComponentNode {
  kind: "component";
  type: string;
  disabled: boolean;
  fields: ComponentFieldNode[];
  span: Span;
  comments: string[];
  /** Comments before the closing `}`. */
  trailingComments: string[];
}

/** The seven scene node types. */
export type NodeType = "camera" | "rect" | "sprite" | "nineslice" | "text" | "progress" | "group";

/**
 * A scene node. `props` holds the form-specific values:
 * `at` and `size` (vec), `fill`, `color`, `align`, `font` and `sprite` (ident), `text` (str). A text node's `size` is a
 * whole number (`size=2`, the glyph scale 1..8), not the `WxH` vec of a rect.
 * For `sprite` nodes `props.sprite` is always the resolved sprite name: the explicit
 * `sprite id: name at ...` form stores `name`, and the shorthand `sprite id at ...` stores `id`.
 * `bind` is the binding expression of `text` and `progress` nodes.
 */
export interface SceneNode {
  kind: "node";
  nodeType: NodeType;
  id: string;
  props: Record<string, Value>;
  bind: Expr | null;
  children: SceneNode[];
  components: ComponentNode[];
  span: Span;
  comments: string[];
  /** Comments before the closing `}` of the node body. */
  trailingComments: string[];
}

// ---------------------------------------------------------------- declarations

/** One `char color` line of a palette. `color` is `transparent`, `#rrggbb` or `#rrggbbaa` (lowercase). */
export interface PaletteEntryNode {
  kind: "palette-entry";
  char: string;
  color: string;
  span: Span;
  comments: string[];
}

/** `palette name { . transparent  k #1a1c2c }`. */
export interface PaletteNode {
  kind: "palette";
  name: string;
  entries: PaletteEntryNode[];
  span: Span;
  comments: string[];
  trailingComments: string[];
}

/** One animation frame of a sprite: grid rows kept as raw text. */
export interface FrameNode {
  kind: "frame";
  rows: string[];
  /** Where each row starts, for row-length diagnostics. */
  rowSpans: Span[];
}

/** `sprite name WxH [palette=p] [fps=n] { rows }` or `sprite name WxH from "file.png"`. */
export interface SpriteNode {
  kind: "sprite";
  name: string;
  width: number;
  height: number;
  palette: string | null;
  fps: number | null;
  /** External PNG or Aseprite path, or null for an inline grid. */
  from: string | null;
  frames: FrameNode[];
  span: Span;
  comments: string[];
  /** Comments inside the grid body, before its closing `}`. */
  trailingComments: string[];
}

/** One glyph of a bitmap font: the character it draws and its grid rows. */
export interface GlyphNode {
  kind: "glyph";
  /** The character the glyph draws, from the quoted label of its `--- "A"` line. */
  char: string;
  rows: string[];
  /** Where each row starts, for row-length diagnostics. */
  rowSpans: Span[];
  /** The label of the glyph (its `--- "A"` line). */
  span: Span;
  comments: string[];
}

/**
 * `font big 5x7 palette=sweetie advance=6 { --- "A"  rows ... }`: a bitmap font of equally sized glyph grids.
 * Text nodes pick it with `font=big`. Every non-transparent pixel of a glyph is ink, drawn in the text color. Without a
 * `palette`, `.` is empty and every other char is ink. `advance` (pixels from one glyph's left edge to the next) defaults to `width + 1`.
 */
export interface FontNode {
  kind: "font";
  name: string;
  width: number;
  height: number;
  palette: string | null;
  advance: number | null;
  glyphs: GlyphNode[];
  span: Span;
  comments: string[];
  /** Comments inside the body, before its closing `}`. */
  trailingComments: string[];
}

/** `nineslice sprite { top T right R bottom B left L [fill stretch|tile] }`. */
export interface NineSliceNode {
  kind: "nineslice";
  sprite: string;
  top: number;
  right: number;
  bottom: number;
  left: number;
  fill: "stretch" | "tile" | null;
  span: Span;
  comments: string[];
  trailingComments: string[];
}

/** View model property types. */
export type ViewModelPropType = "number" | "text" | "bool" | "trigger";

/** `hp: number = 72 range 0..100`. */
export interface ViewModelPropNode {
  kind: "viewmodel-prop";
  name: string;
  type: ViewModelPropType;
  default: Value | null;
  range: { min: number; max: number } | null;
  span: Span;
  comments: string[];
}

/** `viewmodel Player { ... }`. */
export interface ViewModelNode {
  kind: "viewmodel";
  name: string;
  props: ViewModelPropNode[];
  span: Span;
  comments: string[];
  trailingComments: string[];
}

/** `script "./scripts/PlayerController.ts"`. */
export interface ScriptNode {
  kind: "script";
  path: string;
  span: Span;
  comments: string[];
}

/**
 * `physics { gravity 0,300  scale 16  rate 60  layers default player  deterministic true }`:
 * the physics world settings of an artboard (spec `physics-rapier`). Every setting is optional;
 * a missing one means the default (gravity 0,300 px/s², 16 px per meter, 60 Hz, one `default` layer).
 */
export interface PhysicsNode {
  kind: "physics";
  /** Gravity in px/s². */
  gravity: { x: number; y: number } | null;
  /** Pixels per meter. */
  scale: number | null;
  /** Physics steps per second. */
  rate: number | null;
  /** Named collision layers; the position in the list is the layer's bit. */
  layers: string[] | null;
  /** Use the cross-platform deterministic Rapier build. */
  deterministic: boolean | null;
  span: Span;
  comments: string[];
  trailingComments: string[];
}

/** `artboard Hud 96x64 bg=k label="Heads-up display" { physics { ... } nodes }`. */
export interface ArtboardNode {
  kind: "artboard";
  name: string;
  width: number;
  height: number;
  bg: string | null;
  /** The accessible name of the artboard's canvas (`label="..."`), or null. Added by `a11y-runtime`. */
  label: string | null;
  /**
   * `fit [pad=N]`: at runtime the artboard (and the player's canvas) is as big as its content plus `N` pixels, every frame, so a
   * component that grows (a fit-to-text button) is never cut off or padded. The declared size is the size in the editor.
   */
  fit?: number | null;
  /** The `physics { }` settings block, or null when the artboard uses the defaults. */
  physics: PhysicsNode | null;
  nodes: SceneNode[];
  span: Span;
  comments: string[];
  trailingComments: string[];
}

/** `prefab Gem: gem { components and child nodes }`. */
export interface PrefabNode {
  kind: "prefab";
  name: string;
  sprite: string;
  components: ComponentNode[];
  children: SceneNode[];
  span: Span;
  comments: string[];
  trailingComments: string[];
}

/** One hold key of a timeline track: `4:1`. */
export interface TimelineKeyNode {
  kind: "key";
  frame: number;
  value: Value;
  span: Span;
}

/** `ghost.frame  0:0  4:1`. */
export interface TimelineTrackNode {
  kind: "track";
  node: string;
  prop: string;
  keys: TimelineKeyNode[];
  span: Span;
  comments: string[];
}

/** `timeline idle_float 16f fps=8 loop { tracks }`. */
export interface TimelineNode {
  kind: "timeline";
  name: string;
  frames: number;
  fps: number;
  loop: boolean;
  tracks: TimelineTrackNode[];
  span: Span;
  comments: string[];
  trailingComments: string[];
}

/** `state low { play idle_float  play low_blink }`. */
export interface StateNode {
  kind: "state";
  name: string;
  plays: { name: string; span: Span }[];
  /** `goto <Artboard>`: entering the state switches the player to that artboard. */
  goto?: { name: string; span: Span } | null;
  span: Span;
  comments: string[];
  /** Comments inside the state body, before its closing `}`. */
  trailingComments: string[];
}

/** The `from` of a transition that applies in every state. */
export const ANY_STATE = "*";

/**
 * The interaction states of a node a machine `when` condition can read: `start_btn.hovered`, `start_btn.pressed`,
 * `start_btn.focused`. They are ordinary two-segment paths to the parser; the validator and the engine give them their meaning.
 *
 * @example
 * (NODE_INPUTS as readonly string[]).includes("hovered"); // true
 */
export const NODE_INPUTS = ["hovered", "pressed", "focused"] as const;

/** One of {@link NODE_INPUTS}. */
export type NodeInputName = (typeof NODE_INPUTS)[number];

/** What makes a transition fire. */
export type TransitionTrigger =
  | { kind: "when"; expr: Expr }
  | { kind: "on"; path: PathExprNode }
  | { kind: "afterEnd" }
  | { kind: "afterMs"; ms: number };

/** `idle -> low when Player.hp < 25`. `from` is a state name or {@link ANY_STATE}. */
export interface TransitionNode {
  kind: "transition";
  from: string;
  to: string;
  trigger: TransitionTrigger;
  /** The `from` token. */
  span: Span;
  toSpan: Span;
  comments: string[];
}

/** `machine Hud_Logic { initial idle  state idle { ... }  idle -> low when ... }`. */
export interface MachineNode {
  kind: "machine";
  name: string;
  /** Every `initial` line in order. A valid machine has exactly one. */
  initials: { name: string; span: Span; comments: string[] }[];
  states: StateNode[];
  transitions: TransitionNode[];
  span: Span;
  comments: string[];
  trailingComments: string[];
}

/** Any top-level declaration. */
export type DeclNode =
  | PaletteNode
  | SpriteNode
  | FontNode
  | NineSliceNode
  | ViewModelNode
  | ScriptNode
  | ArtboardNode
  | PrefabNode
  | TimelineNode
  | MachineNode;

/**
 * A whole `.grd` file.
 *
 * `version` is null when the header is missing. Comments that are not attached to any
 * declaration are kept in `headerComments` (before the header) and `trailingComments`
 * (after the last declaration).
 */
export interface FileNode {
  kind: "file";
  version: number | null;
  versionSpan: Span;
  headerComments: string[];
  decls: DeclNode[];
  trailingComments: string[];
}

/** Names of the node forms, in the order the parser recognizes them. */
export const NODE_TYPES: readonly NodeType[] = ["camera", "rect", "sprite", "nineslice", "text", "progress", "group"];

/**
 * Returns a deep copy of `x` with every `span`, `valueSpan`, `toSpan`, `versionSpan` and
 * `rowSpans` property removed. Round-trip tests use it to compare ASTs "ignoring spans".
 *
 * @example
 * expect(stripSpans(parse(print(ast)).file)).toEqual(stripSpans(ast));
 */
export function stripSpans<T>(x: T): T {
  return strip(x) as T;
}

function strip(x: unknown): unknown {
  if (Array.isArray(x)) {
    const out: unknown[] = new Array<unknown>(x.length);
    for (let i = 0; i < x.length; i++) out[i] = strip(x[i]);
    return out;
  }
  if (x !== null && typeof x === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(x)) {
      if (key === "span" || key === "valueSpan" || key === "toSpan" || key === "versionSpan" || key === "rowSpans") continue;
      out[key] = strip((x as Record<string, unknown>)[key]);
    }
    return out;
  }
  return x;
}
