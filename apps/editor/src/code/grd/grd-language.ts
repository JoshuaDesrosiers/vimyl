/**
 * The `.grd` language mode of the code editor.
 *
 * The syntax tree is built from `@griddle/lang`'s own lexer, which is the one place that knows the language's modes (sprite and
 * font grids, palette entries) and the one the compiler uses. That lexer is, in effect, the generated artifact of the
 * `grd-language` EBNF, so the editor cannot disagree with the compiler about what a token is. A separate LR grammar (the
 * original plan) could not tell a transition that starts a line from an expression that continues one without newline tokens, and
 * would have repeated the lexer in a second language. The tree has the shape a Lezer grammar would give: a `File` of declaration
 * nodes with `Block`s, `Component`s (a PascalCase type and its block), grids, palette entries, and token leaves. It drives
 * highlighting, folding, bracket matching, indentation and the completion context.
 *
 * Semantic checks (types, references, ranges) are `@griddle/lang`'s `validate`; `grd-lint.ts` shows them inline.
 */
import { foldNodeProp, indentNodeProp, Language, defineLanguageFacet, LanguageSupport, type TreeIndentContext } from "@codemirror/language";
import { NodeProp, NodeSet, NodeType, Parser, Tree, type Input, type PartialParse, type TreeFragment } from "@lezer/common";
import { styleTags, tags as t } from "@lezer/highlight";
import { lex, TK, type TokenStream } from "@griddle/lang";

/** The words that start a top-level declaration. */
export const DECL_KEYWORDS: readonly string[] = ["palette", "sprite", "font", "nineslice", "viewmodel", "script", "artboard", "prefab", "timeline", "machine"];

/** The words that start a node. */
export const NODE_KEYWORDS: readonly string[] = ["camera", "rect", "sprite", "nineslice", "text", "progress", "group", "physics"];

/** Every word the language gives a meaning to (they are highlighted as keywords). */
export const KEYWORDS: ReadonlySet<string> = new Set([
  "griddle", ...DECL_KEYWORDS, ...NODE_KEYWORDS,
  "at", "size", "fill", "color", "align", "bind", "font", "opacity", "blend", "frame", "clip", "fit", "pad", "goto", "advance", "palette", "initial", "state", "play", "when", "on", "after", "end", "loop", "from", "range",
  "true", "false", "and", "or", "not", "fps", "gravity", "scale", "rate", "layers", "deterministic", "top", "right", "bottom", "left", "stretch", "tile",
  "number", "bool", "trigger", "ms", "transparent", "disabled", "label", "bg",
]);

/** The node types of the tree, in id order (the id is the index). */
const TYPE_NAMES = [
  "File", "Decl", "Block", "GridBlock", "PaletteBlock", "Component",
  "Keyword", "TypeName", "Word", "Number", "Size", "String", "Color", "Comment", "GridRow", "FrameSep", "PaletteChar", "Operator", "Punct", "Error",
] as const;

type TypeName = (typeof TYPE_NAMES)[number];
const ID = Object.fromEntries(TYPE_NAMES.map((n, i) => [n, i])) as Record<TypeName, number>;

const blockProp = new NodeProp<boolean>();

const NODE_SET: NodeSet = new NodeSet(TYPE_NAMES.map((name, id) => NodeType.define({ id, name, top: name === "File", props: [] }))).extend(
  styleTags({
    Keyword: t.keyword,
    TypeName: t.typeName,
    Word: t.variableName,
    Number: t.number,
    Size: t.number,
    String: t.string,
    Color: t.number,
    Comment: t.lineComment,
    GridRow: t.special(t.string),
    FrameSep: t.separator,
    PaletteChar: t.atom,
    Operator: t.operator,
    Punct: t.punctuation,
    "Block GridBlock PaletteBlock": t.brace,
    Error: t.invalid,
  }),
  foldNodeProp.add({
    "Block GridBlock PaletteBlock": (node) => (node.to - node.from > 2 ? { from: node.from + 1, to: node.to - 1 } : null),
  }),
  indentNodeProp.add({
    "Block GridBlock PaletteBlock": (cx: TreeIndentContext) => cx.baseIndent + cx.unit,
  }),
  blockProp.add({ "Block GridBlock PaletteBlock": true }),
);

/** A node of the tree under construction. */
interface Draft {
  type: TypeName;
  from: number;
  to: number;
  kids: Draft[];
}

const OPERATORS = new Set<number>([TK.Colon, TK.DotDot, TK.Dot, TK.Equals, TK.EqEq, TK.NotEq, TK.Lt, TK.Le, TK.Gt, TK.Ge, TK.Plus, TK.Minus, TK.Star, TK.Slash, TK.Percent, TK.Arrow]);
const PUNCT = new Set<number>([TK.Comma, TK.LBracket, TK.RBracket, TK.LParen, TK.RParen]);

/** True when only spaces and tabs come before `at` on its line. */
function firstOnLine(source: string, at: number): boolean {
  for (let i = at - 1; i >= 0; i--) {
    const c = source.charCodeAt(i);
    if (c === 10) return true;
    if (c !== 32 && c !== 9 && c !== 13) return false;
  }
  return true;
}

function leafType(ts: TokenStream, i: number): TypeName {
  const k = ts.kinds[i]!;
  if (k === TK.Ident) {
    const word = ts.source.slice(ts.starts[i]!, ts.ends[i]!);
    if (KEYWORDS.has(word)) return "Keyword";
    const c = word.charCodeAt(0);
    return c >= 65 && c <= 90 ? "TypeName" : "Word";
  }
  if (k === TK.Number) return "Number";
  if (k === TK.Size) return "Size";
  if (k === TK.String) return "String";
  if (k === TK.Color) return "Color";
  if (k === TK.PChar) return "PaletteChar";
  if (k === TK.Row) return "GridRow";
  if (k === TK.FrameSep) return "FrameSep";
  if (OPERATORS.has(k)) return "Operator";
  if (PUNCT.has(k)) return "Punct";
  return "Error";
}

/**
 * Builds the tree of a `.grd` source.
 *
 * @example
 * const tree = buildGrdTree("griddle 1\npalette p { k #000000 }");
 * tree.topNode.firstChild!.name; // "Decl"
 */
export function buildGrdTree(source: string): Tree {
  const ts = lex(source);
  const root: Draft = { type: "File", from: 0, to: source.length, kids: [] };
  // The open containers: the file, at most one declaration, then blocks.
  const stack: Draft[] = [root];
  let decl: Draft | null = null;
  let declWord = "";
  const top = (): Draft => stack[stack.length - 1]!;
  const closeDecl = (): void => {
    if (decl === null) return;
    // Everything above the declaration on the stack is a block that was never closed: it ends where what it holds ends.
    while (stack.length > 1) {
      const d = stack.pop()!;
      d.to = Math.max(d.from, d.kids[d.kids.length - 1]?.to ?? d.from);
      if (d === decl) break;
    }
    decl = null;
  };

  let ci = 0;
  const comment = (limit: number): void => {
    while (ci < ts.commentCount && ts.commentStarts[ci]! < limit) {
      // The lexer records the text after the `//`.
      top().kids.push({ type: "Comment", from: ts.commentStarts[ci]! - 2, to: ts.commentEnds[ci]!, kids: [] });
      ci++;
    }
  };
  const gridWord = (): "GridBlock" | "PaletteBlock" | "Block" => (declWord === "sprite" || declWord === "font" ? "GridBlock" : declWord === "palette" ? "PaletteBlock" : "Block");

  for (let i = 0; i < ts.count; i++) {
    const kind = ts.kinds[i]!;
    if (kind === TK.EOF) break;
    const from = ts.starts[i]!;
    const to = ts.ends[i]!;
    comment(from);
    // A declaration keyword first on its line, outside every block: the previous declaration ends here.
    if (kind === TK.Ident && stack.length === 1 + (decl === null ? 0 : 1)) {
      const word = source.slice(from, to);
      if (DECL_KEYWORDS.includes(word) && firstOnLine(source, from)) {
        closeDecl();
        decl = { type: "Decl", from, to, kids: [] };
        declWord = word;
        root.kids.push(decl);
        stack.length = 1;
        stack.push(decl);
      }
    }
    if (kind === TK.LBrace) {
      const parent = top();
      const block: Draft = { type: parent === decl ? gridWord() : "Block", from, to, kids: [] };
      // A PascalCase type (and an optional `disabled`) right before the brace makes a component block.
      let start = parent.kids.length;
      const last = parent.kids[start - 1];
      if (last !== undefined && last.type === "Keyword" && source.slice(last.from, last.to) === "disabled") start--;
      const typed = parent.kids[start - 1];
      if (parent !== decl && typed !== undefined && typed.type === "TypeName") {
        const comp: Draft = { type: "Component", from: typed.from, to, kids: parent.kids.splice(start - 1) };
        parent.kids.push(comp);
        comp.kids.push(block);
        stack.push(comp, block);
      } else {
        parent.kids.push(block);
        stack.push(block);
      }
      continue;
    }
    if (kind === TK.RBrace) {
      let open = top();
      if (open.type === "Component" || open === root || open === decl) {
        // A stray `}`.
        top().kids.push({ type: "Error", from, to, kids: [] });
        continue;
      }
      open.to = to;
      stack.pop();
      open = top();
      if (open.type === "Component") {
        open.to = to;
        stack.pop();
      }
      continue;
    }
    top().kids.push({ type: leafType(ts, i), from, to, kids: [] });
  }
  comment(Number.MAX_SAFE_INTEGER);
  // Unclosed blocks end at the end of what they hold.
  closeDecl();
  while (stack.length > 1) {
    const d = stack.pop()!;
    d.to = Math.max(d.from, d.kids[d.kids.length - 1]?.to ?? d.from);
  }
  // Comments were added in token order, which is source order; sort in case a comment landed inside a block it does not belong to.
  const buffer: number[] = [];
  const flatten = (d: Draft): void => {
    const at = buffer.length;
    d.kids.sort((a, b) => a.from - b.from);
    for (const k of d.kids) flatten(k);
    buffer.push(ID[d.type], d.from, d.to, buffer.length - at + 4);
  };
  for (const k of root.kids) flatten(k);
  return Tree.build({ buffer, nodeSet: NODE_SET, topID: ID.File, length: source.length });
}

class GrdParser extends Parser {
  createParse(input: Input, _fragments: readonly TreeFragment[], ranges: readonly { from: number; to: number }[]): PartialParse {
    const from = ranges[0]?.from ?? 0;
    const to = ranges[ranges.length - 1]?.to ?? input.length;
    let done: Tree | null = null;
    const parse = { parsedPos: from, stoppedAt: null as number | null };
    return {
      get parsedPos(): number {
        return parse.parsedPos;
      },
      get stoppedAt(): number | null {
        return parse.stoppedAt;
      },
      advance(): Tree {
        done ??= buildGrdTree(input.read(from, to));
        parse.parsedPos = to;
        return done;
      },
      stopAt(): void {
        // The whole file is parsed in one step.
      },
    };
  }
}

const facet = defineLanguageFacet({
  commentTokens: { line: "//" },
  closeBrackets: { brackets: ["(", "[", "{", '"'] },
  indentOnInput: /^\s*\}$/,
});

/** The `.grd` language. */
export const grdLanguage: Language = new Language(facet, new GrdParser(), [], "grd");

/** The language support to add to an editor (the language plus nothing else: the other features are separate extensions). */
export function grd(): LanguageSupport {
  return new LanguageSupport(grdLanguage);
}
