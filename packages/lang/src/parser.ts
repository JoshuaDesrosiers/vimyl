/**
 * Recursive-descent parser for Griddle Markup (.grd).
 *
 * The grammar is LL(1): declarations start with a lowercase keyword, node forms with a
 * lowercase node keyword, components with a PascalCase type. The parser never throws.
 * Every problem becomes a `Diagnostic`, and after an error it resynchronizes at the end of
 * the current item (`}` or the next line-leading name) or at the next column-1 top-level
 * keyword, so one pass reports every error.
 */
import { diag, type Diagnostic, type Span } from "./diagnostics";
import {
  ANY_STATE,
  NODE_TYPES,
  type ArtboardNode,
  type BinaryOp,
  type ComponentFieldNode,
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
  type PaletteEntryNode,
  type PaletteNode,
  type PathExprNode,
  type PhysicsNode,
  type PrefabNode,
  type SceneNode,
  type ScriptNode,
  type SpriteNode,
  type StateNode,
  type TemplatePart,
  type TimelineKeyNode,
  type TimelineNode,
  type TimelineTrackNode,
  type TransitionNode,
  type TransitionTrigger,
  type Value,
  type ViewModelNode,
  type ViewModelPropNode,
  type ViewModelPropType,
} from "./ast";
import { lex, TK, TOKEN_NAMES, type TokenStream } from "./lexer";

/** Result of {@link parse}: the AST plus every lexical and syntax diagnostic, sorted by position. */
export interface ParseResult {
  file: FileNode;
  diagnostics: Diagnostic[];
}

const NODE_KEYWORDS: ReadonlySet<string> = new Set<string>(NODE_TYPES);
const TOP_KEYWORDS: ReadonlySet<string> = new Set([
  "palette",
  "sprite",
  "font",
  "nineslice",
  "viewmodel",
  "script",
  "artboard",
  "prefab",
  "timeline",
  "machine",
]);
/** Top-level keywords that can safely end a block at column 1. `sprite` and `nineslice` are also node forms. */
const ABORT_KEYWORDS: ReadonlySet<string> = new Set([
  "palette",
  "font",
  "viewmodel",
  "script",
  "artboard",
  "prefab",
  "timeline",
  "machine",
]);
const VM_TYPES: ReadonlySet<string> = new Set(["number", "text", "bool", "trigger"]);
const PHYSICS_KEYS: ReadonlySet<string> = new Set(["gravity", "scale", "rate", "layers", "deterministic"]);

const BINARY_BY_KIND: Readonly<Record<number, BinaryOp>> = {
  [TK.EqEq]: "==",
  [TK.NotEq]: "!=",
  [TK.Lt]: "<",
  [TK.Le]: "<=",
  [TK.Gt]: ">",
  [TK.Ge]: ">=",
};

class Parser {
  readonly ts: TokenStream;
  readonly src: string;
  readonly kinds: Uint8Array;
  readonly starts: Uint32Array;
  readonly ends: Uint32Array;
  readonly lines: Uint32Array;
  readonly last: number;
  pos = 0;
  cp = 0;
  diags: Diagnostic[] = [];

  constructor(ts: TokenStream) {
    this.ts = ts;
    this.src = ts.source;
    this.kinds = ts.kinds;
    this.starts = ts.starts;
    this.ends = ts.ends;
    this.lines = ts.lines;
    this.last = ts.count - 1;
  }

  // ------------------------------------------------------------ token helpers

  kind(): number {
    return this.kinds[this.pos]!;
  }

  kindAt(i: number): number {
    return this.kinds[i > this.last ? this.last : i]!;
  }

  text(i: number): string {
    return this.src.slice(this.starts[i]!, this.ends[i]!);
  }

  spanAt(i: number): Span {
    const line = this.lines[i]!;
    return { line, col: this.starts[i]! - this.ts.lineStarts[line - 1]! + 1, len: this.ends[i]! - this.starts[i]! };
  }

  /** True when the current token is the identifier `word` (no allocation). */
  isWord(word: string): boolean {
    return (
      this.kinds[this.pos] === TK.Ident &&
      this.ends[this.pos]! - this.starts[this.pos]! === word.length &&
      this.src.startsWith(word, this.starts[this.pos]!)
    );
  }

  isWordAt(i: number, word: string): boolean {
    return (
      this.kindAt(i) === TK.Ident &&
      this.ends[i]! - this.starts[i]! === word.length &&
      this.src.startsWith(word, this.starts[i]!)
    );
  }

  adjacent(a: number, b: number): boolean {
    return this.ends[a] === this.starts[b];
  }

  firstOnLine(i: number): boolean {
    return i === 0 || this.lines[i - 1]! < this.lines[i]!;
  }

  atColumn1(i: number): boolean {
    return this.starts[i] === this.ts.lineStarts[this.lines[i]! - 1];
  }

  /** True at a column-1 top-level keyword that should end an unclosed block. */
  atAbortKeyword(): boolean {
    return (
      this.kinds[this.pos] === TK.Ident && this.atColumn1(this.pos) && ABORT_KEYWORDS.has(this.text(this.pos))
    );
  }

  describe(i: number): string {
    const k = this.kindAt(i);
    if (k === TK.EOF) return "end of file";
    if (k === TK.Ident || k === TK.Number || k === TK.Size) return `\`${this.text(i)}\``;
    if (k === TK.String) return "a string";
    return TOKEN_NAMES[k] ?? "something else";
  }

  // ------------------------------------------------------------ diagnostics

  error(code: string, message: string, span: Span, hint?: string): void {
    this.diags.push(diag("error", code, message, span, hint));
  }

  /** Reports at the current token, unless the lexer already reported a problem there. */
  errorHere(code: string, message: string, hint?: string): void {
    if (this.kind() === TK.Error) return;
    this.diags.push(diag("error", code, message, this.spanAt(this.pos), hint));
  }

  expected(what: string, hint?: string): void {
    this.errorHere("parse/expected-token", `expected ${what}, found ${this.describe(this.pos)}`, hint);
  }

  /** Consumes a token of `kind` and returns its index, or reports and returns -1. */
  expect(kind: number): number {
    if (this.kinds[this.pos] === kind) return this.pos++;
    this.expected(TOKEN_NAMES[kind] ?? "a token");
    return -1;
  }

  /** Consumes an identifier and returns its index, or reports and returns -1. */
  expectIdent(what: string): number {
    if (this.kinds[this.pos] === TK.Ident) return this.pos++;
    this.expected(what);
    return -1;
  }

  expectWord(word: string): boolean {
    if (this.isWord(word)) {
      this.pos++;
      return true;
    }
    this.expected(`\`${word}\``);
    return false;
  }

  /**
   * Consumes the closing `}` of a block, or reports that the block is never closed.
   * Returns the comments that sat before the `}`: the block's trailing comments.
   */
  closeBlock(owner: Span, what: string): string[] {
    if (this.kinds[this.pos] === TK.RBrace) {
      const trailing = this.takeComments(this.pos);
      this.pos++;
      return trailing;
    }
    this.error(
      "parse/unclosed-block",
      `the \`{\` of ${what} is never closed`,
      owner,
      "add a closing `}` after the last item",
    );
    return this.takeComments(this.pos - 1);
  }

  /**
   * Takes every comment that has not been used yet and lies before (or directly in front of)
   * token `tokenIndex`. Callers use it for the leading comments of an item and, at a closing
   * `}`, for the trailing comments of a block. Nothing is ever skipped, so no comment is lost.
   */
  takeComments(tokenIndex: number): string[] {
    const ts = this.ts;
    let out: string[] | null = null;
    while (this.cp < ts.commentCount && ts.commentBefore[this.cp]! <= tokenIndex) {
      if (out === null) out = [];
      out.push(this.src.slice(ts.commentStarts[this.cp]!, ts.commentEnds[this.cp]!));
      this.cp++;
    }
    return out ?? [];
  }

  // ------------------------------------------------------------ recovery

  /** Skips the rest of a broken item inside a block. Stops before the block's `}`. */
  syncItem(): void {
    let depth = 0;
    let first = true;
    while (this.kinds[this.pos] !== TK.EOF) {
      const k = this.kinds[this.pos]!;
      if (k === TK.RBrace) {
        if (depth === 0) return;
        depth--;
        this.pos++;
        if (depth === 0) return;
        first = false;
        continue;
      }
      if (!first) {
        if (this.atAbortKeyword()) return;
        if (depth === 0 && k === TK.Ident && this.firstOnLine(this.pos)) return;
      }
      if (k === TK.LBrace) depth++;
      this.pos++;
      first = false;
    }
  }

  /** Skips to the next column-1 top-level keyword (or EOF) after a failed declaration head. */
  recoverTop(): void {
    // Never step past the end-of-file token: callers can fail right at EOF (for example `palette` as the last word).
    if (this.kinds[this.pos] === TK.EOF) return;
    this.pos++;
    while (this.kinds[this.pos] !== TK.EOF) {
      if (this.kinds[this.pos] === TK.Ident && this.atColumn1(this.pos) && TOP_KEYWORDS.has(this.text(this.pos))) return;
      this.pos++;
    }
  }

  // ------------------------------------------------------------ file

  parseFile(): FileNode {
    let version: number | null = null;
    let versionSpan: Span = { line: 1, col: 1, len: 0 };
    let headerComments: string[] = [];
    if (this.isWord("griddle")) {
      headerComments = this.takeComments(0);
      this.pos++;
      if (this.kind() === TK.Number) {
        const t = this.text(this.pos);
        versionSpan = this.spanAt(this.pos);
        if (isDigits(t)) version = Number(t);
        else
          this.error(
            "parse/bad-header",
            `the format version must be a whole number, found \`${t}\``,
            versionSpan,
            "write the header as `griddle 1`",
          );
        this.pos++;
      } else {
        this.expected("a version number after `griddle`", "write the header as `griddle 1`");
      }
    } else {
      this.error(
        "parse/missing-header",
        "the file must start with a `griddle <version>` header",
        { line: 1, col: 1, len: this.src.length > 0 ? 1 : 0 },
        "add `griddle 1` as the first line",
      );
    }

    const decls: DeclNode[] = [];
    while (this.kind() !== TK.EOF) {
      const before = this.pos;
      const decl = this.parseDecl();
      if (decl !== null) decls.push(decl);
      if (this.pos === before) this.pos++;
    }
    const trailingComments = this.takeComments(this.pos);
    return { kind: "file", version, versionSpan, headerComments, decls, trailingComments };
  }

  parseDecl(): DeclNode | null {
    if (this.kind() !== TK.Ident) {
      this.errorHere(
        "parse/unexpected-token",
        `expected a declaration, found ${this.describe(this.pos)}`,
        "declarations start with palette, sprite, font, nineslice, viewmodel, script, artboard, prefab, timeline or machine",
      );
      this.recoverTop();
      return null;
    }
    const word = this.text(this.pos);
    switch (word) {
      case "palette":
        return this.parsePalette();
      case "sprite":
        return this.parseSprite();
      case "font":
        return this.parseFont();
      case "nineslice":
        return this.parseNineSlice();
      case "viewmodel":
        return this.parseViewModel();
      case "script":
        return this.parseScript();
      case "artboard":
        return this.parseArtboard();
      case "prefab":
        return this.parsePrefab();
      case "timeline":
        return this.parseTimeline();
      case "machine":
        return this.parseMachine();
      default:
        this.error(
          "parse/unknown-declaration",
          `unknown declaration \`${word}\``,
          this.spanAt(this.pos),
          "declarations start with palette, sprite, font, nineslice, viewmodel, script, artboard, prefab, timeline or machine",
        );
        this.recoverTop();
        return null;
    }
  }

  // ------------------------------------------------------------ palette

  parsePalette(): PaletteNode | null {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const nameTok = this.expectIdent("a palette name");
    if (nameTok < 0) {
      this.recoverTop();
      return null;
    }
    const name = this.text(nameTok);
    const span = this.spanAt(nameTok);
    const entries: PaletteEntryNode[] = [];
    if (this.expect(TK.LBrace) < 0) {
      this.recoverTop();
      return null;
    }
    for (;;) {
      const k = this.kind();
      if (k === TK.RBrace || k === TK.EOF) break;
      if (k === TK.PChar) {
        const ch = this.pos++;
        const entryComments = this.takeComments(ch);
        const ck = this.kind();
        if (ck === TK.Color || ck === TK.Ident) {
          const colorTok = this.pos++;
          const color = this.parseColor(colorTok);
          if (color !== null) {
            entries.push({ kind: "palette-entry", char: this.text(ch), color, span: this.spanAt(ch), comments: entryComments });
          }
        } else {
          this.error(
            "parse/bad-palette-entry",
            `palette entry '${this.text(ch)}' has no color`,
            this.spanAt(ch),
            `write it as \`${this.text(ch)}  #rrggbb\` or \`${this.text(ch)}  transparent\``,
          );
        }
        continue;
      }
      this.errorHere("parse/unexpected-token", `unexpected ${this.describe(this.pos)} in palette`);
      this.pos++;
    }
    const trailingComments = this.closeBlock(span, `palette \`${name}\``);
    return { kind: "palette", name, entries, span, comments, trailingComments };
  }

  /** Validates a palette color token and returns its canonical (lowercase) text, or null after reporting. */
  parseColor(i: number): string | null {
    const t = this.text(i);
    if (this.kindAt(i) === TK.Ident) {
      if (t === "transparent") return t;
    } else if ((t.length === 7 || t.length === 9) && isHex(t, 1)) {
      return t.toLowerCase();
    }
    this.error(
      "parse/bad-palette-entry",
      `invalid palette color \`${t}\``,
      this.spanAt(i),
      "use #rrggbb, #rrggbbaa or transparent",
    );
    return null;
  }

  // ------------------------------------------------------------ sprite

  parseSprite(): SpriteNode | null {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const nameTok = this.expectIdent("a sprite name");
    if (nameTok < 0) {
      this.recoverTop();
      return null;
    }
    const name = this.text(nameTok);
    const span = this.spanAt(nameTok);
    let width = 0;
    let height = 0;
    if (this.kind() === TK.Size) {
      const s = this.parseSizeToken();
      width = s.w;
      height = s.h;
    } else {
      this.expected("a size like 12x12", "sprites declare their size, for example `sprite ghost 12x12`");
    }
    let palette: string | null = null;
    let fps: number | null = null;
    let from: string | null = null;
    let frames: FrameNode[] = [];
    let trailingComments: string[] = [];
    for (;;) {
      if (this.isWord("palette")) {
        this.pos++;
        if (this.expect(TK.Equals) >= 0) {
          const t = this.expectIdent("a palette name");
          if (t >= 0) palette = this.text(t);
        }
      } else if (this.isWord("fps")) {
        this.pos++;
        if (this.expect(TK.Equals) >= 0) {
          if (this.kind() === TK.Number) fps = Number(this.text(this.pos++));
          else this.expected("a number");
        }
      } else break;
    }
    if (this.isWord("from")) {
      this.pos++;
      if (this.kind() === TK.String) from = this.unescape(this.pos++);
      else this.expected("a quoted file path", 'write it as `from "./art/ghost.png"`');
    } else if (this.kind() === TK.LBrace) {
      this.pos++;
      frames = this.parseGrid();
      trailingComments = this.closeBlock(span, `sprite \`${name}\``);
    } else {
      this.expected("`{` or `from`", 'draw the sprite in a `{ ... }` grid or load it with `from "file.png"`');
      this.syncItem();
    }
    return { kind: "sprite", name, width, height, palette, fps, from, frames, span, comments, trailingComments };
  }

  parseGrid(): FrameNode[] {
    const frames: FrameNode[] = [];
    let cur: FrameNode | null = null;
    let pending = false;
    for (;;) {
      const k = this.kind();
      if (k === TK.Row) {
        if (cur === null) {
          cur = { kind: "frame", rows: [], rowSpans: [] };
          frames.push(cur);
        }
        cur.rows.push(this.text(this.pos));
        cur.rowSpans.push(this.spanAt(this.pos));
        this.pos++;
      } else if (k === TK.FrameSep) {
        if (cur === null) frames.push({ kind: "frame", rows: [], rowSpans: [] });
        cur = null;
        pending = true;
        this.pos++;
      } else if (k === TK.RBrace || k === TK.EOF) {
        break;
      } else if (k === TK.Ident && this.atColumn1(this.pos) && TOP_KEYWORDS.has(this.text(this.pos))) {
        break;
      } else {
        this.errorHere("parse/unexpected-token", `unexpected ${this.describe(this.pos)} in sprite grid`);
        this.pos++;
      }
    }
    if (pending && cur === null) frames.push({ kind: "frame", rows: [], rowSpans: [] });
    return frames;
  }

  // ------------------------------------------------------------ font

  /**
   * `font name WxH [palette=p] [advance=n] { --- "A" rows... }`. Every glyph starts with a `--- "<char>"` line (the char is quoted
   * so any printable character, even `}` or `-`, can be a glyph); the rows after it are its grid.
   */
  parseFont(): FontNode | null {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const nameTok = this.expectIdent("a font name");
    if (nameTok < 0) {
      this.recoverTop();
      return null;
    }
    const name = this.text(nameTok);
    const span = this.spanAt(nameTok);
    let width = 0;
    let height = 0;
    if (this.kind() === TK.Size) {
      const s = this.parseSizeToken();
      width = s.w;
      height = s.h;
    } else {
      this.expected("a size like 5x7", "fonts declare the size of every glyph, for example `font big 5x7`");
    }
    let palette: string | null = null;
    let advance: number | null = null;
    for (;;) {
      if (this.isWord("palette")) {
        this.pos++;
        if (this.expect(TK.Equals) >= 0) {
          const t = this.expectIdent("a palette name");
          if (t >= 0) palette = this.text(t);
        }
      } else if (this.isWord("advance")) {
        this.pos++;
        if (this.expect(TK.Equals) >= 0) {
          if (this.kind() === TK.Number) advance = Number(this.text(this.pos++));
          else this.expected("a number");
        }
      } else break;
    }
    const glyphs: GlyphNode[] = [];
    let trailingComments: string[] = [];
    if (this.kind() === TK.LBrace) {
      this.pos++;
      let cur: GlyphNode | null = null;
      for (;;) {
        const k = this.kind();
        if (k === TK.FrameSep) {
          const leading = this.takeComments(this.pos);
          const line = this.lines[this.pos]!;
          this.pos++;
          let char = "";
          let labelSpan = this.spanAt(this.pos - 1);
          if (this.kind() === TK.Row && this.lines[this.pos] === line) {
            labelSpan = this.spanAt(this.pos);
            char = this.glyphLabel(this.pos);
            this.pos++;
          } else {
            this.error("parse/missing-part", `a glyph needs its character after \`---\``, labelSpan, `write the glyph's character in quotes, for example \`--- "A"\``);
          }
          cur = { kind: "glyph", char, rows: [], rowSpans: [], span: labelSpan, comments: leading };
          glyphs.push(cur);
        } else if (k === TK.Row) {
          if (cur === null) {
            this.errorHere("parse/missing-part", `glyph rows must follow a \`--- "<char>"\` line`, `start the glyph with \`--- "A"\``);
          } else {
            cur.rows.push(this.text(this.pos));
            cur.rowSpans.push(this.spanAt(this.pos));
          }
          this.pos++;
        } else if (k === TK.RBrace || k === TK.EOF) {
          break;
        } else if (k === TK.Ident && this.atColumn1(this.pos) && TOP_KEYWORDS.has(this.text(this.pos))) {
          break;
        } else {
          this.errorHere("parse/unexpected-token", `unexpected ${this.describe(this.pos)} in font grid`);
          this.pos++;
        }
      }
      trailingComments = this.closeBlock(span, `font \`${name}\``);
    } else {
      this.expected("`{`", "draw the glyphs in a `{ ... }` body");
      this.syncItem();
    }
    return { kind: "font", name, width, height, palette, advance, glyphs, span, comments, trailingComments };
  }

  /** The character of a glyph label token: `"A"` (with `\"` and `\\` escapes). Anything else is kept as written so the validator can name it. */
  glyphLabel(i: number): string {
    const t = this.text(i);
    if (t.length >= 3 && t.charCodeAt(0) === 34 && t.charCodeAt(t.length - 1) === 34) {
      const inner = t.slice(1, -1);
      if (inner.length === 2 && inner.charCodeAt(0) === 92 && (inner.charCodeAt(1) === 34 || inner.charCodeAt(1) === 92)) return inner.charAt(1);
      return inner;
    }
    this.error("parse/expected-token", `expected a quoted glyph character, found \`${t}\``, this.spanAt(i), `write it as \`--- "${t.charAt(0)}"\``);
    return t;
  }

  parseSizeToken(): { w: number; h: number } {
    const t = this.text(this.pos);
    const x = t.indexOf("x");
    this.pos++;
    return { w: Number(t.slice(0, x)), h: Number(t.slice(x + 1)) };
  }

  // ------------------------------------------------------------ nineslice

  parseNineSlice(): NineSliceNode | null {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const nameTok = this.expectIdent("the name of the sprite to slice");
    if (nameTok < 0) {
      this.recoverTop();
      return null;
    }
    const span = this.spanAt(nameTok);
    const node: NineSliceNode = {
      kind: "nineslice",
      sprite: this.text(nameTok),
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      fill: null,
      span,
      comments,
      trailingComments: [],
    };
    if (this.expect(TK.LBrace) < 0) {
      this.recoverTop();
      return null;
    }
    const seen = new Set<string>();
    for (;;) {
      const k = this.kind();
      if (k === TK.RBrace || k === TK.EOF) break;
      if (k !== TK.Ident) {
        this.errorHere("parse/unexpected-token", `unexpected ${this.describe(this.pos)} in nineslice rule`);
        this.pos++;
        continue;
      }
      if (this.atAbortKeyword()) break;
      const key = this.text(this.pos);
      const keySpan = this.spanAt(this.pos);
      if (key === "fill") {
        this.pos++;
        if (this.isWord("stretch")) node.fill = "stretch";
        else if (this.isWord("tile")) node.fill = "tile";
        else {
          this.expected("`stretch` or `tile`");
          continue;
        }
        this.pos++;
      } else if (key === "top" || key === "right" || key === "bottom" || key === "left") {
        this.pos++;
        if (this.kind() === TK.Number) {
          node[key] = Number(this.text(this.pos++));
          seen.add(key);
        } else this.expected("a margin in pixels");
      } else {
        this.error(
          "parse/unexpected-token",
          `unknown nineslice option \`${key}\``,
          keySpan,
          "use top, right, bottom, left and fill",
        );
        this.pos++;
      }
    }
    node.trailingComments = this.closeBlock(span, `nineslice \`${node.sprite}\``);
    for (const m of ["top", "right", "bottom", "left"]) {
      if (!seen.has(m)) {
        this.error("parse/missing-part", `nineslice \`${node.sprite}\` is missing \`${m}\``, span, `add \`${m} <pixels>\``);
      }
    }
    return node;
  }

  // ------------------------------------------------------------ viewmodel

  parseViewModel(): ViewModelNode | null {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const nameTok = this.expectIdent("a view model name");
    if (nameTok < 0) {
      this.recoverTop();
      return null;
    }
    const name = this.text(nameTok);
    const span = this.spanAt(nameTok);
    if (this.expect(TK.LBrace) < 0) {
      this.recoverTop();
      return null;
    }
    const props: ViewModelPropNode[] = [];
    for (;;) {
      const k = this.kind();
      if (k === TK.RBrace || k === TK.EOF) break;
      if (this.atAbortKeyword()) break;
      const before = this.pos;
      const p = this.parseViewModelProp();
      if (p !== null) props.push(p);
      else this.syncItem();
      if (this.pos === before) this.pos++;
    }
    const trailingComments = this.closeBlock(span, `viewmodel \`${name}\``);
    return { kind: "viewmodel", name, props, span, comments, trailingComments };
  }

  parseViewModelProp(): ViewModelPropNode | null {
    if (this.kind() !== TK.Ident) {
      this.errorHere("parse/unexpected-token", `expected a property name, found ${this.describe(this.pos)}`);
      return null;
    }
    const nameTok = this.pos++;
    const comments = this.takeComments(nameTok);
    const span = this.spanAt(nameTok);
    if (this.expect(TK.Colon) < 0) return null;
    if (this.kind() !== TK.Ident || !VM_TYPES.has(this.text(this.pos))) {
      this.expected("a type: number, text, bool or trigger");
      return null;
    }
    const type = this.text(this.pos++) as ViewModelPropType;
    let def: Value | null = null;
    let range: { min: number; max: number } | null = null;
    if (this.kind() === TK.Equals) {
      this.pos++;
      def = this.parseValue();
      if (def === null) return null;
    }
    if (this.isWord("range")) {
      this.pos++;
      const min = this.parseSignedNumber();
      if (min === null) return null;
      if (this.expect(TK.DotDot) < 0) return null;
      const max = this.parseSignedNumber();
      if (max === null) return null;
      range = { min, max };
    }
    return { kind: "viewmodel-prop", name: this.text(nameTok), type, default: def, range, span, comments };
  }

  // ------------------------------------------------------------ script

  parseScript(): ScriptNode | null {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    if (this.kind() !== TK.String) {
      this.expected("a quoted script path", 'write it as `script "./scripts/Name.ts"`');
      this.recoverTop();
      return null;
    }
    const span = this.spanAt(this.pos);
    const path = this.unescape(this.pos++);
    return { kind: "script", path, span, comments };
  }

  // ------------------------------------------------------------ artboard, prefab, nodes

  parseArtboard(): ArtboardNode | null {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const nameTok = this.expectIdent("an artboard name");
    if (nameTok < 0) {
      this.recoverTop();
      return null;
    }
    const name = this.text(nameTok);
    const span = this.spanAt(nameTok);
    let width = 0;
    let height = 0;
    if (this.kind() === TK.Size) {
      const s = this.parseSizeToken();
      width = s.w;
      height = s.h;
    } else this.expected("a size like 96x64");
    let fit: number | null = null;
    if (this.isWord("fit")) {
      this.pos++;
      fit = 0;
      if (this.isWord("pad") && this.kindAt(this.pos + 1) === TK.Equals) {
        this.pos += 2;
        if (this.kind() === TK.Number) fit = Number(this.text(this.pos++));
        else this.expected("a padding in pixels", "write it as `fit pad=2`");
      }
    }
    let bg: string | null = null;
    if (this.isWord("bg")) {
      this.pos++;
      if (this.expect(TK.Equals) >= 0) bg = this.parsePChar();
    }
    let label: string | null = null;
    if (this.isWord("label")) {
      this.pos++;
      if (this.expect(TK.Equals) >= 0) {
        if (this.kind() === TK.String) label = this.unescape(this.pos++);
        else this.expected("a quoted label", 'write it as `label="Heads-up display"`');
      }
    }
    if (this.expect(TK.LBrace) < 0) {
      this.recoverTop();
      return null;
    }
    const body = this.parseBody(span, `artboard \`${name}\``, true);
    if (body.components.length > 0) {
      for (const c of body.components) {
        this.error(
          "parse/artboard-component",
          `components cannot be placed directly on an artboard (\`${c.type}\`)`,
          c.span,
          "put the component on a node, for example a `camera` or `group` node",
        );
      }
    }
    return fit === null
      ? { kind: "artboard", name, width, height, bg, label, physics: body.physics, nodes: body.nodes, span, comments, trailingComments: body.trailing }
      : { kind: "artboard", name, width, height, bg, label, fit, physics: body.physics, nodes: body.nodes, span, comments, trailingComments: body.trailing };
  }

  parsePrefab(): PrefabNode | null {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const nameTok = this.expectIdent("a prefab name");
    if (nameTok < 0) {
      this.recoverTop();
      return null;
    }
    const name = this.text(nameTok);
    const span = this.spanAt(nameTok);
    let sprite = "";
    if (this.expect(TK.Colon) >= 0) {
      const t = this.expectIdent("the prefab's sprite name");
      if (t >= 0) sprite = this.text(t);
    }
    if (this.expect(TK.LBrace) < 0) {
      this.recoverTop();
      return null;
    }
    const body = this.parseBody(span, `prefab \`${name}\``);
    return { kind: "prefab", name, sprite, components: body.components, children: body.nodes, span, comments, trailingComments: body.trailing };
  }

  /**
   * Parses the items of a node/prefab/artboard body after `{`, including the closing `}`.
   * An artboard body (`artboard = true`) may also hold one `physics { }` block.
   */
  parseBody(
    owner: Span,
    what: string,
    artboard = false,
  ): { nodes: SceneNode[]; components: ComponentNode[]; trailing: string[]; physics: PhysicsNode | null } {
    const nodes: SceneNode[] = [];
    const components: ComponentNode[] = [];
    let physics: PhysicsNode | null = null;
    for (;;) {
      const k = this.kind();
      if (k === TK.RBrace) {
        const trailing = this.takeComments(this.pos);
        this.pos++;
        return { nodes, components, trailing, physics };
      }
      if (k === TK.EOF || this.atAbortKeyword()) {
        const trailing = this.closeBlock(owner, what);
        return { nodes, components, trailing, physics };
      }
      const before = this.pos;
      if (k === TK.Ident) {
        const word = this.text(this.pos);
        if (artboard && word === "physics" && this.kindAt(this.pos + 1) === TK.LBrace) {
          const block = this.parsePhysics();
          if (physics === null) physics = block;
          else this.error("parse/unexpected-token", "an artboard can have only one `physics` block", block.span, "merge the settings into the first block");
        } else if (NODE_KEYWORDS.has(word)) {
          nodes.push(this.parseNode(word as NodeType));
        } else {
          const c0 = word.charCodeAt(0);
          if (c0 >= 65 && c0 <= 90) components.push(this.parseComponent());
          else {
            this.error(
              "parse/unknown-node-type",
              `unknown node type \`${word}\``,
              this.spanAt(this.pos),
              "node types are camera, rect, sprite, nineslice, text, progress and group; components are PascalCase",
            );
            this.syncItem();
          }
        }
      } else {
        this.errorHere("parse/unexpected-token", `unexpected ${this.describe(this.pos)}, expected a node or a component`);
        this.syncItem();
      }
      if (this.pos === before) this.pos++;
    }
  }

  /** Parses `physics { gravity X,Y  scale N  rate N  layers [a, b]  deterministic true }`. `this.pos` is at `physics`. */
  parsePhysics(): PhysicsNode {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const span = this.spanAt(kw);
    const node: PhysicsNode = { kind: "physics", gravity: null, scale: null, rate: null, layers: null, deterministic: null, span, comments, trailingComments: [] };
    this.pos++; // the `{`, checked by the caller
    const seen = new Set<string>();
    for (;;) {
      const k = this.kind();
      if (k === TK.RBrace || k === TK.EOF) break;
      if (k !== TK.Ident) {
        this.errorHere("parse/unexpected-token", `unexpected ${this.describe(this.pos)} in physics settings`);
        this.pos++;
        continue;
      }
      if (this.atAbortKeyword()) break;
      const key = this.text(this.pos);
      const keySpan = this.spanAt(this.pos);
      this.pos++;
      if (!PHYSICS_KEYS.has(key)) {
        this.error("parse/unexpected-token", `unknown physics setting \`${key}\``, keySpan, "use gravity, scale, rate, layers and deterministic");
        this.skipToSetting();
        continue;
      }
      if (seen.has(key)) this.error("parse/unexpected-token", `physics setting \`${key}\` is written twice`, keySpan, "keep one of them");
      seen.add(key);
      let good = false;
      switch (key) {
        case "gravity": {
          const x = this.parseSignedNumber();
          if (x === null || this.expect(TK.Comma) < 0) break;
          const y = this.parseSignedNumber();
          if (y !== null) {
            node.gravity = { x, y };
            good = true;
          }
          break;
        }
        case "scale":
        case "rate": {
          const n = this.parseSignedNumber();
          if (n !== null) {
            node[key] = n;
            good = true;
          }
          break;
        }
        case "layers":
          node.layers = this.parseLayerList();
          good = node.layers !== null;
          break;
        default:
          if (this.isWord("true") || this.isWord("false")) {
            node.deterministic = this.text(this.pos++) === "true";
            good = true;
          } else this.expected("`true` or `false`");
      }
      // After a bad value, skip to the next setting so the mistake is reported once.
      if (!good) this.skipToSetting();
    }
    node.trailingComments = this.closeBlock(span, "`physics`");
    return node;
  }

  /** Skips tokens up to the next physics setting name, the closing `}` or the end of the file. */
  skipToSetting(): void {
    for (;;) {
      const k = this.kind();
      if (k === TK.RBrace || k === TK.EOF || this.atAbortKeyword()) return;
      if (k === TK.Ident && PHYSICS_KEYS.has(this.text(this.pos))) return;
      this.pos++;
    }
  }

  /** Parses `[default, player, enemy]`. Returns null after reporting. */
  parseLayerList(): string[] | null {
    if (this.expect(TK.LBracket) < 0) return null;
    const names: string[] = [];
    while (this.kind() === TK.Ident) {
      names.push(this.text(this.pos++));
      if (this.kind() !== TK.Comma) break;
      this.pos++;
    }
    if (this.expect(TK.RBracket) < 0) return null;
    return names;
  }

  parseNode(nodeType: NodeType): SceneNode {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const kwSpan = this.spanAt(kw);
    const idTok = this.expectIdent(`an id for the ${nodeType}`);
    const id = idTok >= 0 ? this.text(idTok) : "";
    const span = idTok >= 0 ? this.spanAt(idTok) : kwSpan;
    const node: SceneNode = {
      kind: "node",
      nodeType,
      id,
      props: {},
      bind: null,
      children: [],
      components: [],
      span,
      comments,
      trailingComments: [],
    };
    const props = node.props;
    switch (nodeType) {
      case "camera":
      case "group":
        break;
      case "rect": {
        this.parseAt(node, true);
        this.parseSizeProp(node, true);
        if (this.isWord("fill")) {
          this.pos++;
          if (this.expect(TK.Equals) >= 0) {
            const c = this.parsePChar();
            if (c !== null) props.fill = { t: "ident", v: c };
          }
        } else this.missing(node, "`fill=<char>`");
        break;
      }
      case "sprite":
        // `sprite id: name at X,Y`, or the shorthand `sprite id at X,Y` where the id is the sprite name.
        if (this.kind() === TK.Colon) this.parseSpriteRef(node);
        else if (id.length > 0) props.sprite = { t: "ident", v: id };
        this.parseAt(node, true);
        break;
      case "nineslice": {
        this.parseSpriteRef(node);
        this.parseAt(node, true);
        this.parseSizeProp(node, true);
        break;
      }
      case "text": {
        this.parseAt(node, false);
        if (this.kind() === TK.String) props.text = { t: "str", v: this.unescape(this.pos++) };
        for (;;) {
          if (this.isWord("color")) {
            this.pos++;
            if (this.expect(TK.Equals) >= 0) {
              const c = this.parsePChar();
              if (c !== null) props.color = { t: "ident", v: c };
            }
          } else if (this.isWord("align")) {
            this.pos++;
            const t = this.expectIdent("left, center or right");
            if (t >= 0) props.align = { t: "ident", v: this.text(t) };
          } else if (this.isWord("font")) {
            this.pos++;
            if (this.expect(TK.Equals) >= 0) {
              const t = this.expectIdent("a font name");
              if (t >= 0) props.font = { t: "ident", v: this.text(t) };
            }
          } else if (this.isWord("size") && this.kindAt(this.pos + 1) === TK.Equals) {
            this.pos += 2;
            if (this.kind() === TK.Number) props.size = { t: "num", v: Number(this.text(this.pos++)) };
            else this.expected("a whole number from 1 to 8", "write the glyph scale as `size=2`");
          } else if (this.isWord("bind")) {
            this.pos++;
            node.bind = this.parseExpr();
          } else break;
        }
        break;
      }
      case "progress": {
        this.parseSpriteRef(node);
        if (this.isWord("bind")) {
          this.pos++;
          node.bind = this.parseExpr();
        } else this.missing(node, "`bind <expression>`");
        break;
      }
    }
    this.parseLook(node);
    if (this.kind() === TK.LBrace) {
      this.pos++;
      const body = this.parseBody(span, `${nodeType} \`${id}\``);
      node.children = body.nodes;
      node.components = body.components;
      node.trailingComments = body.trailing;
    }
    return node;
  }

  /** `frame=2` (sprites and nine-slices), `opacity=0.5` and `blend=add` (every node), after the node's form. */
  parseLook(node: SceneNode): void {
    for (;;) {
      // `clip`: the node clips its children to its box (a clipping mask).
      if (this.isWord("clip") && this.kindAt(this.pos + 1) !== TK.Equals) {
        this.pos++;
        node.props.clip = { t: "bool", v: true };
        continue;
      }
      if (this.isWord("frame") && this.kindAt(this.pos + 1) === TK.Equals) {
        this.pos += 2;
        if (this.kind() === TK.Number) node.props.frame = { t: "num", v: Number(this.text(this.pos++)) };
        else this.expected("a frame number (0 is the first frame)", "write the frame as `frame=1`");
        continue;
      }
      if (this.isWord("opacity") && this.kindAt(this.pos + 1) === TK.Equals) {
        this.pos += 2;
        if (this.kind() === TK.Number) node.props.opacity = { t: "num", v: Number(this.text(this.pos++)) };
        else this.expected("a number from 0 to 1", "write the opacity as `opacity=0.5`");
      } else if (this.isWord("blend") && this.kindAt(this.pos + 1) === TK.Equals) {
        this.pos += 2;
        const t = this.expectIdent("normal, add, multiply or screen");
        if (t >= 0) node.props.blend = { t: "ident", v: this.text(t) };
      } else return;
    }
  }

  missing(node: SceneNode, what: string): void {
    this.error(
      "parse/missing-part",
      `${node.nodeType} \`${node.id}\` is missing ${what}`,
      node.span,
      `add ${what} after the id`,
    );
  }

  parseAt(node: SceneNode, required: boolean): void {
    if (this.isWord("at")) {
      this.pos++;
      const x = this.parseSignedNumber();
      if (x === null) return;
      if (this.expect(TK.Comma) < 0) return;
      const y = this.parseSignedNumber();
      if (y === null) return;
      node.props.at = { t: "vec", x, y };
    } else if (required) this.missing(node, "`at X,Y`");
  }

  parseSizeProp(node: SceneNode, required: boolean): void {
    if (this.isWord("size")) {
      this.pos++;
      // `size fit [pad=X,Y]`: sized by the text it holds (a button that grows with its label).
      if (this.isWord("fit")) {
        this.pos++;
        node.props.size = { t: "ident", v: "fit" };
        if (this.isWord("pad") && this.kindAt(this.pos + 1) === TK.Equals) {
          this.pos += 2;
          const x = this.parseSignedNumber();
          if (x === null) return;
          if (this.expect(TK.Comma) < 0) return;
          const y = this.parseSignedNumber();
          if (y === null) return;
          node.props.pad = { t: "vec", x, y };
        }
        return;
      }
      if (this.kind() === TK.Size) {
        const s = this.parseSizeToken();
        node.props.size = { t: "vec", x: s.w, y: s.h };
      } else this.expected("a size like 62x20, or `fit`");
    } else if (required) this.missing(node, "`size WxH`");
  }

  /** Parses `: <sprite>` of `nineslice` and `progress` nodes. */
  parseSpriteRef(node: SceneNode): void {
    if (this.expect(TK.Colon) < 0) return;
    const t = this.expectIdent("a sprite name");
    if (t >= 0) node.props.sprite = { t: "ident", v: this.text(t) };
  }

  /** Parses one palette char: `s`, `5` or a symbol token. Returns null after reporting. */
  parsePChar(): string | null {
    const k = this.kind();
    if (k === TK.PChar) return this.text(this.pos++);
    if ((k === TK.Ident || k === TK.Number) && this.ends[this.pos]! - this.starts[this.pos]! === 1) {
      return this.text(this.pos++);
    }
    if (k === TK.Ident || k === TK.Number) {
      this.errorHere(
        "parse/expected-token",
        `expected a single palette char, found \`${this.text(this.pos)}\``,
        "palette chars are one character, for example `fill=s`",
      );
      this.pos++;
      return null;
    }
    this.expected("a single palette char");
    return null;
  }

  // ------------------------------------------------------------ components

  parseComponent(): ComponentNode {
    const start = this.pos++;
    const comments = this.takeComments(start);
    const span = this.spanAt(start);
    const comp: ComponentNode = {
      kind: "component",
      type: this.text(start),
      disabled: false,
      fields: [],
      span,
      comments,
      trailingComments: [],
    };
    if (this.isWord("disabled")) {
      this.pos++;
      comp.disabled = true;
    }
    if (this.kind() !== TK.LBrace) {
      this.expected("`{`", `write \`${comp.type} { }\` to use the default values`);
      return comp;
    }
    this.pos++;
    for (;;) {
      const k = this.kind();
      if (k === TK.RBrace) {
        comp.trailingComments = this.takeComments(this.pos);
        this.pos++;
        return comp;
      }
      if (k === TK.EOF || this.atAbortKeyword()) break;
      if (k === TK.Ident) {
        if (this.kindAt(this.pos + 1) !== TK.Colon) {
          // Not `key:`: most likely the block is missing its `}`.
          break;
        }
        const keyTok = this.pos;
        const fieldComments = this.takeComments(keyTok);
        this.pos += 2;
        const valueTok = this.pos;
        const value = this.parseValue();
        if (value !== null) {
          const field: ComponentFieldNode = {
            kind: "field",
            key: this.text(keyTok),
            value,
            span: this.spanAt(keyTok),
            valueSpan: this.spanAt(valueTok),
            comments: fieldComments,
          };
          comp.fields.push(field);
        } else this.syncField();
      } else {
        this.errorHere("parse/unexpected-token", `unexpected ${this.describe(this.pos)} in component \`${comp.type}\``);
        this.syncField();
      }
    }
    comp.trailingComments = this.closeBlock(span, `component \`${comp.type}\``);
    return comp;
  }

  /** Skips to the next `key:` or the closing `}` of a component. Always consumes at least one token unless at `}`. */
  syncField(): void {
    if (this.kind() !== TK.RBrace && this.kind() !== TK.EOF) this.pos++;
    while (this.kind() !== TK.EOF && this.kind() !== TK.RBrace) {
      if (this.kind() === TK.Ident && this.kindAt(this.pos + 1) === TK.Colon) return;
      if (this.atAbortKeyword()) return;
      this.pos++;
    }
  }

  // ------------------------------------------------------------ values

  parseSignedNumber(): number | null {
    let neg = false;
    if (this.kind() === TK.Minus) {
      neg = true;
      this.pos++;
    }
    if (this.kind() !== TK.Number) {
      this.expected("a number");
      return null;
    }
    const n = Number(this.text(this.pos++));
    return neg ? -n : n;
  }

  /** Parses a literal: number, `x,y` vector, bool, identifier, string or `[list]`. Returns null after reporting. */
  parseValue(): Value | null {
    const k = this.kind();
    if (k === TK.Number || k === TK.Minus) {
      const x = this.parseSignedNumber();
      if (x === null) return null;
      // A vector is `x,y` with no whitespace around the comma.
      if (
        this.kind() === TK.Comma &&
        this.adjacent(this.pos - 1, this.pos) &&
        this.adjacent(this.pos, this.pos + 1) &&
        (this.kindAt(this.pos + 1) === TK.Number || this.kindAt(this.pos + 1) === TK.Minus)
      ) {
        this.pos++;
        const y = this.parseSignedNumber();
        if (y === null) return null;
        return { t: "vec", x, y };
      }
      return { t: "num", v: x };
    }
    if (k === TK.Ident) {
      const t = this.text(this.pos++);
      if (t === "true") return { t: "bool", v: true };
      if (t === "false") return { t: "bool", v: false };
      return { t: "ident", v: t };
    }
    if (k === TK.String) return { t: "str", v: this.unescape(this.pos++) };
    if (k === TK.LBracket) {
      this.pos++;
      const items: Value[] = [];
      for (;;) {
        const kk = this.kind();
        if (kk === TK.RBracket) {
          this.pos++;
          return { t: "list", items };
        }
        if (kk === TK.EOF || kk === TK.RBrace) {
          this.expected("`]`");
          return { t: "list", items };
        }
        const v = this.parseValue();
        if (v === null) {
          // skip to the closing bracket
          while (this.kind() !== TK.RBracket && this.kind() !== TK.EOF && this.kind() !== TK.RBrace) this.pos++;
          if (this.kind() === TK.RBracket) this.pos++;
          return { t: "list", items };
        }
        items.push(v);
        if (this.kind() === TK.Comma) this.pos++;
        else if (this.kind() !== TK.RBracket) {
          this.expected("`,` or `]`");
          return { t: "list", items };
        }
      }
    }
    this.expected("a value (number, name, string, x,y or [list])");
    return null;
  }

  /** Decodes a string token. Reports invalid escapes and keeps the raw character. */
  unescape(i: number): string {
    const s = this.starts[i]! + 1;
    const e = this.ends[i]! - 1;
    const src = this.src;
    let hasEscape = false;
    for (let q = s; q < e; q++) {
      if (src.charCodeAt(q) === 92) {
        hasEscape = true;
        break;
      }
    }
    if (!hasEscape) return src.slice(s, e);
    let out = "";
    let p = s;
    while (p < e) {
      const c = src.charCodeAt(p);
      if (c !== 92) {
        let q = p + 1;
        while (q < e && src.charCodeAt(q) !== 92) q++;
        out += src.slice(p, q);
        p = q;
        continue;
      }
      const n = src.charCodeAt(p + 1);
      p += 2;
      switch (n) {
        case 110:
          out += "\n";
          break;
        case 116:
          out += "\t";
          break;
        case 114:
          out += "\r";
          break;
        case 34:
          out += '"';
          break;
        case 92:
          out += "\\";
          break;
        case 117: {
          // \u{HEX}
          if (src.charCodeAt(p) === 123) {
            const close = src.indexOf("}", p);
            if (close > p && close < e && isHex(src.slice(p + 1, close), 0) && close - p - 1 <= 6) {
              const cp = parseInt(src.slice(p + 1, close), 16);
              if (cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) {
                out += String.fromCodePoint(cp);
                p = close + 1;
                break;
              }
            }
          }
          this.badEscape(i, "\\u");
          out += "\\u";
          break;
        }
        default:
          this.badEscape(i, "\\" + (p - 1 < e ? src.charAt(p - 1) : ""));
          out += "\\";
          if (p - 1 < e) out += src.charAt(p - 1);
          break;
      }
    }
    return out;
  }

  badEscape(i: number, seq: string): void {
    this.error(
      "lex/bad-escape",
      `unknown escape sequence \`${seq}\` in string`,
      this.spanAt(i),
      "supported escapes: \\n \\t \\r \\\" \\\\ and \\u{hex}",
    );
  }

  // ------------------------------------------------------------ expressions

  parseExpr(): Expr {
    return this.parseOr();
  }

  bin(op: BinaryOp, left: Expr, right: Expr): Expr {
    return { kind: "binary", op, left, right, span: left.span };
  }

  parseOr(): Expr {
    let left = this.parseAnd();
    while (this.isWord("or")) {
      this.pos++;
      left = this.bin("or", left, this.parseAnd());
    }
    return left;
  }

  parseAnd(): Expr {
    let left = this.parseNot();
    while (this.isWord("and")) {
      this.pos++;
      left = this.bin("and", left, this.parseNot());
    }
    return left;
  }

  parseNot(): Expr {
    if (this.isWord("not")) {
      const span = this.spanAt(this.pos);
      this.pos++;
      return { kind: "unary", op: "not", operand: this.parseNot(), span };
    }
    return this.parseCmp();
  }

  parseCmp(): Expr {
    let left = this.parseAdd();
    for (;;) {
      const op = BINARY_BY_KIND[this.kind()];
      if (op === undefined) return left;
      this.pos++;
      left = this.bin(op, left, this.parseAdd());
    }
  }

  parseAdd(): Expr {
    let left = this.parseMul();
    for (;;) {
      const k = this.kind();
      if (k === TK.Plus) {
        this.pos++;
        left = this.bin("+", left, this.parseMul());
      } else if (k === TK.Minus) {
        this.pos++;
        left = this.bin("-", left, this.parseMul());
      } else return left;
    }
  }

  parseMul(): Expr {
    let left = this.parseUnary();
    for (;;) {
      const k = this.kind();
      // A `*` that starts a transition (`* -> state`) is not a multiplication.
      if (k === TK.Star && this.kindAt(this.pos + 1) !== TK.Arrow) {
        this.pos++;
        left = this.bin("*", left, this.parseUnary());
      } else if (k === TK.Slash) {
        this.pos++;
        left = this.bin("/", left, this.parseUnary());
      } else if (k === TK.Percent) {
        this.pos++;
        left = this.bin("%", left, this.parseUnary());
      } else return left;
    }
  }

  parseUnary(): Expr {
    if (this.kind() === TK.Minus) {
      const span = this.spanAt(this.pos);
      this.pos++;
      if (this.kind() === TK.Number) {
        const n = Number(this.text(this.pos++));
        return { kind: "num", value: -n, span };
      }
      return { kind: "unary", op: "-", operand: this.parseUnary(), span };
    }
    return this.parsePrimary();
  }

  parsePrimary(): Expr {
    const k = this.kind();
    const span = this.spanAt(this.pos);
    if (k === TK.Number) return { kind: "num", value: Number(this.text(this.pos++)), span };
    if (k === TK.String) return this.parseTemplate(this.pos++);
    if (k === TK.LParen) {
      this.pos++;
      const inner = this.parseExpr();
      if (this.kind() === TK.RParen) this.pos++;
      else this.expected("`)`");
      return inner;
    }
    if (k === TK.Ident) {
      const t = this.text(this.pos);
      if (t === "true" || t === "false") {
        this.pos++;
        return { kind: "bool", value: t === "true", span };
      }
      if (t !== "and" && t !== "or" && t !== "not") return this.parsePath();
    }
    this.expected("an expression", "an expression is a number, string, true/false or a Model.prop path");
    return { kind: "num", value: 0, span };
  }

  /** Parses `Name(.name)*`. The current token must be an identifier. */
  parsePath(): PathExprNode {
    const startTok = this.pos;
    const span = this.spanAt(startTok);
    const segments: string[] = [this.text(this.pos++)];
    let endTok = startTok;
    while (this.kind() === TK.Dot) {
      if (this.kindAt(this.pos + 1) !== TK.Ident) {
        this.pos++;
        this.expected("a name after `.`");
        break;
      }
      this.pos++;
      segments.push(this.text(this.pos));
      endTok = this.pos;
      this.pos++;
    }
    if (this.lines[endTok] === this.lines[startTok]) span.len = this.ends[endTok]! - this.starts[startTok]!;
    return { kind: "path", segments, span };
  }

  /** Turns a string token into a plain string expression or a template with `{Path.prop}` parts. */
  parseTemplate(i: number): Expr {
    const span = this.spanAt(i);
    const raw = this.unescape(i);
    const parts: TemplatePart[] = [];
    let text = "";
    let hasPath = false;
    let p = 0;
    const n = raw.length;
    while (p < n) {
      const c = raw.charCodeAt(p);
      if (c === 123) {
        if (raw.charCodeAt(p + 1) === 123) {
          text += "{";
          p += 2;
          continue;
        }
        const close = raw.indexOf("}", p + 1);
        const segs = close < 0 ? null : parsePathText(raw.slice(p + 1, close));
        if (segs === null) {
          this.error(
            "parse/bad-template",
            close < 0 ? "`{` in a bound string is never closed" : `\`{${raw.slice(p + 1, close)}}\` is not a Model.prop path`,
            span,
            "write `{Player.score}` to insert a value, or `{{` to write a literal `{`",
          );
          // Keep the broken piece as literal text so one mistake gives one error.
          const stop = close < 0 ? n : close + 1;
          text += raw.slice(p, stop);
          p = stop;
          continue;
        }
        if (text.length > 0) {
          parts.push({ kind: "text", value: text });
          text = "";
        }
        parts.push({ kind: "path", path: { kind: "path", segments: segs, span } });
        hasPath = true;
        p = close + 1;
        continue;
      }
      if (c === 125) {
        if (raw.charCodeAt(p + 1) === 125) {
          text += "}";
          p += 2;
          continue;
        }
        this.error(
          "parse/bad-template",
          "a lone `}` in a bound string",
          span,
          "write `}}` to insert a literal `}`",
        );
        text += "}";
        p++;
        continue;
      }
      text += raw.charAt(p);
      p++;
    }
    if (!hasPath) return { kind: "str", value: text, span };
    if (text.length > 0) parts.push({ kind: "text", value: text });
    return { kind: "template", parts, span };
  }

  // ------------------------------------------------------------ timeline

  parseTimeline(): TimelineNode | null {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const nameTok = this.expectIdent("a timeline name");
    if (nameTok < 0) {
      this.recoverTop();
      return null;
    }
    const name = this.text(nameTok);
    const span = this.spanAt(nameTok);
    let frames = 0;
    let fps = 0;
    let loop = false;
    if (this.kind() === TK.Number && this.isWordAt(this.pos + 1, "f") && this.adjacent(this.pos, this.pos + 1)) {
      frames = Number(this.text(this.pos));
      this.pos += 2;
    } else {
      this.expected("a length like `16f`", "timelines declare their length in frames, for example `timeline idle 16f fps=8`");
    }
    if (this.isWord("fps")) {
      this.pos++;
      if (this.expect(TK.Equals) >= 0) {
        if (this.kind() === TK.Number) fps = Number(this.text(this.pos++));
        else this.expected("a number");
      }
    } else this.expected("`fps=<n>`");
    if (this.isWord("loop")) {
      this.pos++;
      loop = true;
    }
    if (this.expect(TK.LBrace) < 0) {
      this.recoverTop();
      return null;
    }
    const tracks: TimelineTrackNode[] = [];
    for (;;) {
      const k = this.kind();
      if (k === TK.RBrace || k === TK.EOF) break;
      if (this.atAbortKeyword()) break;
      const before = this.pos;
      const track = this.parseTrack();
      if (track !== null) tracks.push(track);
      else this.syncItem();
      if (this.pos === before) this.pos++;
    }
    const trailingComments = this.closeBlock(span, `timeline \`${name}\``);
    return { kind: "timeline", name, frames, fps, loop, tracks, span, comments, trailingComments };
  }

  parseTrack(): TimelineTrackNode | null {
    if (this.kind() !== TK.Ident) {
      this.errorHere("parse/unexpected-token", `expected a track like \`node.property\`, found ${this.describe(this.pos)}`);
      return null;
    }
    const nodeTok = this.pos++;
    const trackComments = this.takeComments(nodeTok);
    const span = this.spanAt(nodeTok);
    if (this.expect(TK.Dot) < 0) return null;
    const propTok = this.expectIdent("a property name");
    if (propTok < 0) return null;
    const keys: TimelineKeyNode[] = [];
    while (this.kind() === TK.Number) {
      const frameTok = this.pos;
      if (this.kindAt(this.pos + 1) !== TK.Colon) {
        this.pos++;
        this.expected("`:` after the frame number", "keys are written `frame:value`, for example `4:1`");
        return { kind: "track", node: this.text(nodeTok), prop: this.text(propTok), keys, span, comments: trackComments };
      }
      this.pos += 2;
      const value = this.parseValue();
      if (value === null) return { kind: "track", node: this.text(nodeTok), prop: this.text(propTok), keys, span, comments: trackComments };
      keys.push({ kind: "key", frame: Number(this.text(frameTok)), value, span: this.spanAt(frameTok) });
    }
    return { kind: "track", node: this.text(nodeTok), prop: this.text(propTok), keys, span, comments: trackComments };
  }

  // ------------------------------------------------------------ machine

  parseMachine(): MachineNode | null {
    const kw = this.pos++;
    const comments = this.takeComments(kw);
    const nameTok = this.expectIdent("a machine name");
    if (nameTok < 0) {
      this.recoverTop();
      return null;
    }
    const name = this.text(nameTok);
    const span = this.spanAt(nameTok);
    if (this.expect(TK.LBrace) < 0) {
      this.recoverTop();
      return null;
    }
    const initials: { name: string; span: Span; comments: string[] }[] = [];
    const states: StateNode[] = [];
    const transitions: TransitionNode[] = [];
    for (;;) {
      const k = this.kind();
      if (k === TK.RBrace || k === TK.EOF) break;
      if (this.atAbortKeyword()) break;
      const before = this.pos;
      if ((k === TK.Ident || k === TK.Star) && this.kindAt(this.pos + 1) === TK.Arrow) {
        const t = this.parseTransition();
        if (t !== null) transitions.push(t);
        else this.syncItem();
      } else if (this.isWord("initial")) {
        const initialComments = this.takeComments(this.pos);
        this.pos++;
        const t = this.expectIdent("the initial state name");
        if (t >= 0) initials.push({ name: this.text(t), span: this.spanAt(t), comments: initialComments });
        else this.syncItem();
      } else if (this.isWord("state")) {
        const s = this.parseState();
        if (s !== null) states.push(s);
        else this.syncItem();
      } else {
        this.errorHere(
          "parse/unexpected-token",
          `unexpected ${this.describe(this.pos)} in machine`,
          "machines contain `initial <state>`, `state <name> { ... }` and `from -> to when/on/after ...`",
        );
        this.syncItem();
      }
      if (this.pos === before) this.pos++;
    }
    const trailingComments = this.closeBlock(span, `machine \`${name}\``);
    return { kind: "machine", name, initials, states, transitions, span, comments, trailingComments };
  }

  parseState(): StateNode | null {
    const stateComments = this.takeComments(this.pos);
    this.pos++;
    const nameTok = this.expectIdent("a state name");
    if (nameTok < 0) return null;
    const span = this.spanAt(nameTok);
    const name = this.text(nameTok);
    if (this.expect(TK.LBrace) < 0) return null;
    const plays: { name: string; span: Span }[] = [];
    let goto: { name: string; span: Span } | null = null;
    let trailingComments: string[] = [];
    for (;;) {
      const k = this.kind();
      if (k === TK.RBrace) {
        trailingComments = this.takeComments(this.pos);
        this.pos++;
        break;
      }
      if (k === TK.EOF || this.atAbortKeyword()) {
        trailingComments = this.closeBlock(span, `state \`${name}\``);
        break;
      }
      if (this.isWord("play")) {
        this.pos++;
        const t = this.expectIdent("a timeline name");
        if (t >= 0) plays.push({ name: this.text(t), span: this.spanAt(t) });
      } else if (this.isWord("goto")) {
        this.pos++;
        const t = this.expectIdent("an artboard name");
        if (t >= 0) goto = { name: this.text(t), span: this.spanAt(t) };
      } else {
        this.errorHere("parse/unexpected-token", `unexpected ${this.describe(this.pos)} in state, expected \`play <timeline>\` or \`goto <Artboard>\``);
        this.pos++;
      }
    }
    return goto === null ? { kind: "state", name, plays, span, comments: stateComments, trailingComments } : { kind: "state", name, plays, goto, span, comments: stateComments, trailingComments };
  }

  parseTransition(): TransitionNode | null {
    const fromTok = this.pos++;
    const transitionComments = this.takeComments(fromTok);
    const from = this.kindAt(fromTok) === TK.Star ? ANY_STATE : this.text(fromTok);
    const span = this.spanAt(fromTok);
    this.pos++; // ->
    const toTok = this.expectIdent("the target state name");
    if (toTok < 0) return null;
    const toSpan = this.spanAt(toTok);
    const to = this.text(toTok);
    let trigger: TransitionTrigger;
    if (this.isWord("when")) {
      this.pos++;
      trigger = { kind: "when", expr: this.parseExpr() };
    } else if (this.isWord("on")) {
      this.pos++;
      if (this.kind() !== TK.Ident) {
        this.expected("a trigger like Player.isHurt");
        return null;
      }
      trigger = { kind: "on", path: this.parsePath() };
    } else if (this.isWord("after")) {
      this.pos++;
      if (this.isWord("end")) {
        this.pos++;
        trigger = { kind: "afterEnd" };
      } else if (this.kind() === TK.Number && this.isWordAt(this.pos + 1, "ms") && this.adjacent(this.pos, this.pos + 1)) {
        trigger = { kind: "afterMs", ms: Number(this.text(this.pos)) };
        this.pos += 2;
      } else {
        this.expected("`end` or a delay like `500ms`");
        return null;
      }
    } else {
      this.expected("`when <expr>`, `on <trigger>` or `after end`", "every transition needs a condition");
      return null;
    }
    return { kind: "transition", from, to, trigger, span, toSpan, comments: transitionComments };
  }
}

function isDigits(t: string): boolean {
  if (t.length === 0) return false;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

/** True when every char of `t` from `from` is a hex digit and there is at least one. */
function isHex(t: string, from: number): boolean {
  if (t.length <= from) return false;
  for (let i = from; i < t.length; i++) {
    const c = t.charCodeAt(i);
    const ok = (c >= 48 && c <= 57) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70);
    if (!ok) return false;
  }
  return true;
}

/** Splits `Player.score` (surrounding spaces allowed) into segments, or returns null if it is not a path. */
function parsePathText(t: string): string[] | null {
  const s = t.trim();
  if (s.length === 0) return null;
  const segs = s.split(".");
  for (const seg of segs) {
    if (seg.length === 0) return null;
    for (let i = 0; i < seg.length; i++) {
      const c = seg.charCodeAt(i);
      const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || (i > 0 && c >= 48 && c <= 57);
      if (!ok) return null;
    }
  }
  return segs;
}

/**
 * Parses a `.grd` source into an AST and diagnostics. Never throws, and reports every
 * syntax error in one pass.
 *
 * @example
 * const { file, diagnostics } = parse('griddle 1\n\npalette p { k #000000 }');
 * file.decls[0]?.kind; // "palette"
 * diagnostics; // []
 */
export function parse(source: string): ParseResult {
  const ts = lex(source);
  const parser = new Parser(ts);
  const file = parser.parseFile();
  const diagnostics = ts.diagnostics.concat(parser.diags);
  diagnostics.sort((a, b) => a.span.line - b.span.line || a.span.col - b.span.col);
  return { file, diagnostics };
}
