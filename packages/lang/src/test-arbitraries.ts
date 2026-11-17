/**
 * TEST-ONLY fast-check arbitraries that generate valid `.grd` ASTs.
 *
 * "Valid" here means the AST has the canonical shape the parser produces: names avoid the
 * grammar's keywords, template strings have at least one interpolation, sprite frames are
 * non-empty, and so on. Semantic validity (palettes exist, types match) is not required,
 * because these ASTs drive the print/parse round-trip properties, not the validator.
 */
import fc from "fast-check";
import {
  ZERO_SPAN,
  type ArtboardNode,
  type PhysicsNode,
  type BinaryOp,
  type ComponentNode,
  type DeclNode,
  type Expr,
  type FileNode,
  type FontNode,
  type FrameNode,
  type GlyphNode,
  type MachineNode,
  type NineSliceNode,
  type NodeType,
  type PaletteNode,
  type PathExprNode,
  type PrefabNode,
  type SceneNode,
  type ScriptNode,
  type SpriteNode,
  type TemplatePart,
  type TimelineNode,
  type TransitionTrigger,
  type Value,
  type ViewModelNode,
} from "./index";

/** Words the grammar gives meaning to; generated names never collide with them. */
const RESERVED = new Set([
  "griddle", "palette", "sprite", "font", "advance", "nineslice", "viewmodel", "script", "artboard", "prefab", "timeline", "machine",
  "camera", "rect", "text", "progress", "group", "at", "size", "fill", "bg", "color", "align", "bind", "top", "right",
  "bottom", "left", "stretch", "tile", "initial", "state", "play", "when", "on", "after", "end", "loop", "fps", "from",
  "range", "disabled", "true", "false", "and", "or", "not", "number", "bool", "trigger", "transparent", "f", "ms",
]);

const sample = <T>(items: readonly T[]): fc.Arbitrary<T> => fc.constantFrom(...items);

/** A lowercase-or-camelCase identifier that is not a grammar word. */
export const name: fc.Arbitrary<string> = fc
  .oneof(
    sample(["ghost", "moon", "hp_fill", "main", "floor", "isHurt", "score", "idle", "low", "x1", "_tmp"]),
    fc.stringMatching(/^[a-zA-Z_][a-zA-Z0-9_]{0,6}$/),
  )
  .filter((s) => !RESERVED.has(s));

/** A PascalCase type name (components, prefabs, view models, machines, artboards). */
export const typeName: fc.Arbitrary<string> = fc.oneof(
  sample(["Hud", "Player", "RigidBody", "Hud_Logic", "Gem"]),
  fc.stringMatching(/^[A-Z][A-Za-z0-9_]{0,6}$/),
);

const PCHARS = [..."abcxyzKQ019_.,:;!?*+-@$%^&()[]<>~|'\\`é█"];
/** A single palette char usable after `=` and in palette bodies. */
export const pchar: fc.Arbitrary<string> = sample(PCHARS);
const ROW_CHARS = [..."abkw019.,:;!?*+-=_@$%^&()[]<>~|'\\é█"];

const loneSurrogate = fc.integer({ min: 0xd800, max: 0xdfff }).map((c) => String.fromCharCode(c));
/** Strings with quotes, backslashes, braces, control chars, newlines and lone surrogates. */
export const text: fc.Arbitrary<string> = fc
  .array(
    fc.oneof(
      { weight: 6, arbitrary: fc.char() },
      { weight: 2, arbitrary: sample(['"', "\\", "{", "}", "\n", "\t", "\r", "\u0000", "\u007f", "/", "é", "\u{1F47B}", " "]) },
      { weight: 1, arbitrary: loneSurrogate },
    ),
    { maxLength: 10 },
  )
  .map((a) => a.join(""));

/** A comment body: no newlines and no trailing whitespace, as the lexer produces it. */
export const comment: fc.Arbitrary<string> = fc.stringMatching(/^[ -~]{0,16}$/).map((s) => s.trimEnd());
const comments: fc.Arbitrary<string[]> = fc.array(comment, { maxLength: 2 });

/** Any finite or infinite number, including -0, but never NaN. */
export const num: fc.Arbitrary<number> = fc.oneof(
  fc.integer({ min: -1000, max: 1000 }),
  fc.double({ noNaN: true }),
  sample([0, -0, 0.5, 1e21, 1e-7, 5e-324, Number.MAX_VALUE]),
);
/** A whole number that fits in a size token. */
const uint: fc.Arbitrary<number> = fc.integer({ min: 0, max: 99999 });
const unsigned: fc.Arbitrary<number> = fc.oneof(uint, fc.double({ min: 0, max: 1e6, noNaN: true }), sample([0, 1e21, 1e-7]));

export const value: fc.Arbitrary<Value> = fc.letrec<{ value: Value }>((tie) => ({
  value: fc.oneof(
    { depthSize: "small", maxDepth: 2 },
    num.map((v): Value => ({ t: "num", v })),
    fc.boolean().map((v): Value => ({ t: "bool", v })),
    name.map((v): Value => ({ t: "ident", v })),
    text.map((v): Value => ({ t: "str", v })),
    fc.tuple(num, num).map(([x, y]): Value => ({ t: "vec", x, y })),
    fc.array(tie("value"), { maxLength: 3 }).map((items): Value => ({ t: "list", items })),
  ),
})).value;

// ---------------------------------------------------------------- expressions

const path: fc.Arbitrary<PathExprNode> = fc
  .array(name, { minLength: 1, maxLength: 3 })
  .map((segments) => ({ kind: "path", segments, span: ZERO_SPAN }));

const nonEmptyText: fc.Arbitrary<string> = text.filter((s) => s.length > 0);

const template: fc.Arbitrary<Expr> = fc
  .tuple(
    fc.array(fc.tuple(fc.option(nonEmptyText, { nil: null }), path), { minLength: 1, maxLength: 3 }),
    fc.option(nonEmptyText, { nil: null }),
  )
  .map(([lead, tail]) => {
    const parts: TemplatePart[] = [];
    for (const [t, p] of lead) {
      if (t !== null) parts.push({ kind: "text", value: t });
      parts.push({ kind: "path", path: p });
    }
    if (tail !== null) parts.push({ kind: "text", value: tail });
    return { kind: "template", parts, span: ZERO_SPAN };
  });

const BINARY_OPS: readonly BinaryOp[] = ["or", "and", "==", "!=", "<", "<=", ">", ">=", "+", "-", "*", "/", "%"];

/** An expression tree up to `depth` operators deep. */
export function expr(depth: number): fc.Arbitrary<Expr> {
  const leaf: fc.Arbitrary<Expr> = fc.oneof(
    num.map((value): Expr => ({ kind: "num", value, span: ZERO_SPAN })),
    fc.boolean().map((value): Expr => ({ kind: "bool", value, span: ZERO_SPAN })),
    text.map((value): Expr => ({ kind: "str", value, span: ZERO_SPAN })),
    path,
    template,
  );
  if (depth <= 0) return leaf;
  const inner = expr(depth - 1);
  return fc.oneof(
    { weight: 2, arbitrary: leaf },
    {
      weight: 1,
      arbitrary: fc.tuple(sample(["not", "-"] as const), inner).map(([op, operand]): Expr => ({ kind: "unary", op, operand, span: ZERO_SPAN })),
    },
    {
      weight: 4,
      arbitrary: fc.tuple(sample(BINARY_OPS), inner, inner).map(([op, left, right]): Expr => ({ kind: "binary", op, left, right, span: ZERO_SPAN })),
    },
  );
}

// ---------------------------------------------------------------- nodes and components

export const component: fc.Arbitrary<ComponentNode> = fc
  .record({
    type: typeName,
    disabled: fc.boolean(),
    fields: fc.array(fc.tuple(name, value, comments), { maxLength: 4 }),
    comments,
    trailingComments: comments,
  })
  .map(({ type, disabled, fields, comments, trailingComments }) => ({
    kind: "component",
    type,
    disabled,
    fields: fields.map(([key, v, cm]) => ({ kind: "field" as const, key, value: v, span: ZERO_SPAN, valueSpan: ZERO_SPAN, comments: cm })),
    span: ZERO_SPAN,
    comments,
    trailingComments,
  }));

const ident = (v: string): Value => ({ t: "ident", v });
const vec = (x: number, y: number): Value => ({ t: "vec", x, y });

function baseNode(nodeType: NodeType, id: string, props: Record<string, Value>, bind: Expr | null, children: SceneNode[], components: ComponentNode[], comments: string[], trailingComments: string[]): SceneNode {
  return { kind: "node", nodeType, id, props, bind, children, components, span: ZERO_SPAN, comments, trailingComments };
}

/** A scene node with children down to `depth` levels. */
export function sceneNode(depth: number): fc.Arbitrary<SceneNode> {
  const children: fc.Arbitrary<SceneNode[]> = depth > 0 ? fc.array(sceneNode(depth - 1), { maxLength: 2 }) : fc.constant([]);
  const common = fc.tuple(name, children, fc.array(component, { maxLength: 2 }), comments, comments);
  const at = fc.tuple(num, num).map(([x, y]) => vec(x, y));
  const size = fc.tuple(uint, uint).map(([x, y]) => vec(x, y));
  const bind = expr(2);
  return fc.oneof(
    common.map(([id, ch, co, cm, tr]) => baseNode("camera", id, {}, null, ch, co, cm, tr)),
    common.map(([id, ch, co, cm, tr]) => baseNode("group", id, {}, null, ch, co, cm, tr)),
    fc.tuple(common, at, size, pchar).map(([[id, ch, co, cm, tr], a, s, f]) => baseNode("rect", id, { at: a, size: s, fill: ident(f) }, null, ch, co, cm, tr)),
    // Half of the sprite nodes use the shorthand (the id is the sprite name), half name another sprite.
    fc
      .tuple(common, at, name, fc.boolean())
      .map(([[id, ch, co, cm, tr], a, sp, shorthand]) => baseNode("sprite", id, { sprite: ident(shorthand ? id : sp), at: a }, null, ch, co, cm, tr)),
    fc.tuple(common, name, at, size).map(([[id, ch, co, cm, tr], sp, a, s]) => baseNode("nineslice", id, { sprite: ident(sp), at: a, size: s }, null, ch, co, cm, tr)),
    fc
      .tuple(common, fc.option(at, { nil: null }), fc.option(text, { nil: null }), fc.option(pchar, { nil: null }), fc.option(name, { nil: null }), fc.option(bind, { nil: null }), fc.option(name, { nil: null }), fc.option(unsigned, { nil: null }))
      .map(([[id, ch, co, cm, tr], a, t, c, al, b, fo, sz]) => {
        const props: Record<string, Value> = {};
        if (a !== null) props.at = a;
        if (t !== null) props.text = { t: "str", v: t };
        if (c !== null) props.color = ident(c);
        if (al !== null) props.align = ident(al);
        if (fo !== null) props.font = ident(fo);
        if (sz !== null) props.size = { t: "num", v: sz };
        return baseNode("text", id, props, b, ch, co, cm, tr);
      }),
    fc.tuple(common, name, bind).map(([[id, ch, co, cm, tr], sp, b]) => baseNode("progress", id, { sprite: ident(sp) }, b, ch, co, cm, tr)),
  );
}

// ---------------------------------------------------------------- declarations

const hex = fc.stringMatching(/^[0-9a-f]{6}([0-9a-f]{2})?$/);
const palette: fc.Arbitrary<PaletteNode> = fc
  .record({
    name,
    entries: fc.array(fc.tuple(pchar, fc.oneof(hex.map((h) => `#${h}`), fc.constant("transparent")), comments), { maxLength: 6 }),
    comments,
    trailingComments: comments,
  })
  .map(({ name, entries, comments, trailingComments }) => ({
    kind: "palette",
    name,
    entries: entries.map(([char, color, cm]) => ({ kind: "palette-entry" as const, char, color, span: ZERO_SPAN, comments: cm })),
    span: ZERO_SPAN,
    comments,
    trailingComments,
  }));

const row = fc
  .array(sample(ROW_CHARS), { minLength: 1, maxLength: 8 })
  .map((a) => a.join(""))
  .filter((r) => r !== "---");
const frame: fc.Arbitrary<FrameNode> = fc
  .array(row, { minLength: 1, maxLength: 3 })
  .map((rows) => ({ kind: "frame", rows, rowSpans: rows.map(() => ZERO_SPAN) }));

const sprite: fc.Arbitrary<SpriteNode> = fc
  .record({
    name,
    width: uint,
    height: uint,
    palette: fc.option(name, { nil: null }),
    fps: fc.option(unsigned, { nil: null }),
    from: fc.option(text, { nil: null }),
    frames: fc.array(frame, { maxLength: 3 }),
    comments,
    trailingComments: comments,
  })
  // A `from` sprite has no body, so it has nowhere to keep trailing comments.
  .map((r) => ({
    kind: "sprite",
    ...r,
    frames: r.from !== null ? [] : r.frames,
    trailingComments: r.from !== null ? [] : r.trailingComments,
    span: ZERO_SPAN,
  }));

/** Any visible ASCII char: the printer quotes it, so `"`, `\`, `}` and `-` all have to survive. */
const GLYPH_CHARS = [..."ABab09!?.,:-=_/\\\"{}#()[]*+<>@$%^&|~'`"];
const glyph: fc.Arbitrary<GlyphNode> = fc
  .record({ char: sample(GLYPH_CHARS), rows: fc.array(row, { maxLength: 4 }), comments })
  .map((r) => ({ kind: "glyph", ...r, rowSpans: r.rows.map(() => ZERO_SPAN), span: ZERO_SPAN }));

const font: fc.Arbitrary<FontNode> = fc
  .record({
    name,
    width: uint,
    height: uint,
    palette: fc.option(name, { nil: null }),
    advance: fc.option(unsigned, { nil: null }),
    glyphs: fc.array(glyph, { maxLength: 3 }),
    comments,
    trailingComments: comments,
  })
  .map((r) => ({ kind: "font", ...r, span: ZERO_SPAN }));

const nineslice: fc.Arbitrary<NineSliceNode> = fc
  .record({
    sprite: name,
    top: uint,
    right: uint,
    bottom: uint,
    left: uint,
    fill: fc.option(sample(["stretch", "tile"] as const), { nil: null }),
    comments,
    trailingComments: comments,
  })
  .map((r) => ({ kind: "nineslice", ...r, span: ZERO_SPAN }));

const viewmodel: fc.Arbitrary<ViewModelNode> = fc
  .record({
    name: typeName,
    props: fc.array(
      fc.record({
        name,
        type: sample(["number", "text", "bool", "trigger"] as const),
        default: fc.option(value, { nil: null }),
        range: fc.option(fc.record({ min: num, max: num }), { nil: null }),
        comments,
      }),
      { maxLength: 4 },
    ),
    comments,
    trailingComments: comments,
  })
  .map((r) => ({
    kind: "viewmodel",
    name: r.name,
    props: r.props.map((p) => ({ kind: "viewmodel-prop" as const, ...p, span: ZERO_SPAN })),
    span: ZERO_SPAN,
    comments: r.comments,
    trailingComments: r.trailingComments,
  }));

const script: fc.Arbitrary<ScriptNode> = fc
  .record({ path: text, comments })
  .map((r) => ({ kind: "script", ...r, span: ZERO_SPAN }));

/** Artboard physics settings. Layer names go through `[...]`, so any identifier is safe, even `scale` or `rate`. */
const physics: fc.Arbitrary<PhysicsNode> = fc
  .record({
    gravity: fc.option(fc.record({ x: fc.integer({ min: -999, max: 999 }), y: fc.integer({ min: -999, max: 999 }) }), { nil: null }),
    scale: fc.option(fc.integer({ min: 1, max: 64 }), { nil: null }),
    rate: fc.option(fc.integer({ min: 1, max: 240 }), { nil: null }),
    layers: fc.option(fc.array(name, { maxLength: 4 }), { nil: null }),
    deterministic: fc.option(fc.boolean(), { nil: null }),
    comments,
    trailingComments: comments,
  })
  .map((r) => ({ kind: "physics", ...r, span: ZERO_SPAN }));

const artboard: fc.Arbitrary<ArtboardNode> = fc
  .record({
    name: typeName,
    width: uint,
    height: uint,
    bg: fc.option(pchar, { nil: null }),
    label: fc.option(fc.string({ maxLength: 20 }), { nil: null }),
    physics: fc.option(physics, { nil: null }),
    nodes: fc.array(sceneNode(2), { maxLength: 3 }),
    comments,
    trailingComments: comments,
  })
  .map((r) => ({ kind: "artboard", ...r, span: ZERO_SPAN }));

const prefab: fc.Arbitrary<PrefabNode> = fc
  .record({
    name: typeName,
    sprite: name,
    components: fc.array(component, { maxLength: 3 }),
    children: fc.array(sceneNode(1), { maxLength: 2 }),
    comments,
    trailingComments: comments,
  })
  .map((r) => ({ kind: "prefab", ...r, span: ZERO_SPAN }));

const timeline: fc.Arbitrary<TimelineNode> = fc
  .record({
    name,
    frames: uint,
    fps: unsigned,
    loop: fc.boolean(),
    tracks: fc.array(
      fc.record({ node: name, prop: name, keys: fc.array(fc.record({ frame: uint, value }), { maxLength: 4 }), comments }),
      { maxLength: 3 },
    ),
    comments,
    trailingComments: comments,
  })
  .map((r) => ({
    kind: "timeline",
    ...r,
    tracks: r.tracks.map((t) => ({
      kind: "track" as const,
      node: t.node,
      prop: t.prop,
      keys: t.keys.map((k) => ({ kind: "key" as const, frame: k.frame, value: k.value, span: ZERO_SPAN })),
      span: ZERO_SPAN,
      comments: t.comments,
    })),
    span: ZERO_SPAN,
  }));

const trigger: fc.Arbitrary<TransitionTrigger> = fc.oneof(
  expr(2).map((e): TransitionTrigger => ({ kind: "when", expr: e })),
  path.map((p): TransitionTrigger => ({ kind: "on", path: p })),
  fc.constant<TransitionTrigger>({ kind: "afterEnd" }),
  unsigned.map((ms): TransitionTrigger => ({ kind: "afterMs", ms })),
);

const machine: fc.Arbitrary<MachineNode> = fc
  .record({
    name: typeName,
    initials: fc.array(fc.tuple(name, comments), { maxLength: 2 }),
    states: fc.array(fc.record({ name, plays: fc.array(name, { maxLength: 3 }), comments, trailingComments: comments }), { maxLength: 4 }),
    transitions: fc.array(fc.record({ from: fc.oneof(name, fc.constant("*")), to: name, trigger, comments }), { maxLength: 4 }),
    comments,
    trailingComments: comments,
  })
  .map((r) => ({
    kind: "machine",
    name: r.name,
    initials: r.initials.map(([n, cm]) => ({ name: n, span: ZERO_SPAN, comments: cm })),
    states: r.states.map((s) => ({
      kind: "state" as const,
      name: s.name,
      plays: s.plays.map((p) => ({ name: p, span: ZERO_SPAN })),
      span: ZERO_SPAN,
      comments: s.comments,
      trailingComments: s.trailingComments,
    })),
    transitions: r.transitions.map((t) => ({ kind: "transition" as const, ...t, span: ZERO_SPAN, toSpan: ZERO_SPAN })),
    span: ZERO_SPAN,
    comments: r.comments,
    trailingComments: r.trailingComments,
  }));

export const decl: fc.Arbitrary<DeclNode> = fc.oneof(palette, sprite, font, nineslice, viewmodel, script, artboard, prefab, timeline, machine);

/** A whole valid file. */
export const fileNode: fc.Arbitrary<FileNode> = fc
  .record({
    version: fc.integer({ min: 1, max: 9 }),
    headerComments: comments,
    decls: fc.array(decl, { maxLength: 6 }),
    trailingComments: comments,
  })
  .map((r) => ({ kind: "file", ...r, versionSpan: ZERO_SPAN }));
