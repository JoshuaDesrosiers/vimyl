/**
 * Lexer for Griddle Markup (.grd).
 *
 * Works on char codes only: no per-character string is ever created. Tokens are stored
 * as a struct of arrays (`kinds`, `starts`, `ends`, `lines`) so a 1 MB file lexes into a
 * handful of typed arrays instead of tens of thousands of objects. Comments are trivia kept
 * in a parallel list. Lexical problems become `Diagnostic` values plus an `Error` token.
 *
 * Two bodies use special modes, entered from the declaration header:
 * - `sprite name WxH ... {` lexes each whitespace-separated run as a raw grid `Row`,
 *   with `---` as the frame separator. `font name WxH ... {` lexes the same way (a `--- "A"` line starts the glyph of `A`).
 * - `palette name {` lexes `<char> <color>` pairs, where the char may be any symbol.
 */
import { diag, type Diagnostic } from "./diagnostics";

/** Token kinds. A plain object keeps this safe under `isolatedModules`. */
export const TK = {
  EOF: 0,
  Ident: 1,
  Number: 2,
  /** `12x12`: two integers joined by `x`. */
  Size: 3,
  /** A double-quoted string, including both quotes. Escapes are decoded by the parser. */
  String: 4,
  /** `#rrggbb` or `#rrggbbaa` in a palette body. The parser validates the digits. */
  Color: 5,
  /** A single palette char: in a palette body, or right after `=` as in `fill=.`. */
  PChar: 6,
  /** A raw sprite grid row. */
  Row: 7,
  /** A `---` frame separator in a sprite body. */
  FrameSep: 8,
  LBrace: 9,
  RBrace: 10,
  LBracket: 11,
  RBracket: 12,
  LParen: 13,
  RParen: 14,
  Colon: 15,
  Comma: 16,
  Dot: 17,
  DotDot: 18,
  Equals: 19,
  EqEq: 20,
  NotEq: 21,
  Lt: 22,
  Le: 23,
  Gt: 24,
  Ge: 25,
  Plus: 26,
  Minus: 27,
  Star: 28,
  Slash: 29,
  Percent: 30,
  Arrow: 31,
  Error: 32,
} as const;

/** A token kind value from {@link TK}. */
export type TokenKind = (typeof TK)[keyof typeof TK];

/** Human-readable names of token kinds, for diagnostics. */
export const TOKEN_NAMES: Readonly<Record<number, string>> = {
  [TK.EOF]: "end of file",
  [TK.Ident]: "a name",
  [TK.Number]: "a number",
  [TK.Size]: "a size like 12x12",
  [TK.String]: "a string",
  [TK.Color]: "a color",
  [TK.PChar]: "a palette char",
  [TK.Row]: "a grid row",
  [TK.FrameSep]: "`---`",
  [TK.LBrace]: "`{`",
  [TK.RBrace]: "`}`",
  [TK.LBracket]: "`[`",
  [TK.RBracket]: "`]`",
  [TK.LParen]: "`(`",
  [TK.RParen]: "`)`",
  [TK.Colon]: "`:`",
  [TK.Comma]: "`,`",
  [TK.Dot]: "`.`",
  [TK.DotDot]: "`..`",
  [TK.Equals]: "`=`",
  [TK.EqEq]: "`==`",
  [TK.NotEq]: "`!=`",
  [TK.Lt]: "`<`",
  [TK.Le]: "`<=`",
  [TK.Gt]: "`>`",
  [TK.Ge]: "`>=`",
  [TK.Plus]: "`+`",
  [TK.Minus]: "`-`",
  [TK.Star]: "`*`",
  [TK.Slash]: "`/`",
  [TK.Percent]: "`%`",
  [TK.Arrow]: "`->`",
  [TK.Error]: "an invalid token",
};

/** Result of {@link lex}: tokens and comments as parallel typed arrays. Valid indices are `0..count-1`; the last token is always `EOF`. */
export interface TokenStream {
  readonly source: string;
  /** Number of tokens, including the final `EOF`. */
  count: number;
  kinds: Uint8Array;
  /** Start offset of each token in `source`. */
  starts: Uint32Array;
  /** End offset (exclusive) of each token. */
  ends: Uint32Array;
  /** 1-based line of each token. */
  lines: Uint32Array;
  /** Offset where each line starts; `lineStarts[line - 1]`. */
  lineStarts: Uint32Array;
  lineCount: number;
  commentCount: number;
  /** Start offset of each comment's text (after `//`). */
  commentStarts: Uint32Array;
  /** End offset of each comment's text, trailing whitespace excluded. */
  commentEnds: Uint32Array;
  /** Index of the first token that follows each comment. */
  commentBefore: Uint32Array;
  /** Lexical diagnostics: bad characters, unterminated strings, bad colors. */
  diagnostics: Diagnostic[];
}

// Character classes. Bit 1 = identifier start, 2 = digit, 4 = whitespace (not newline).
const CLS = new Uint8Array(128);
for (let c = 65; c <= 90; c++) CLS[c] = 1;
for (let c = 97; c <= 122; c++) CLS[c] = 1;
CLS[95] = 1;
for (let c = 48; c <= 57; c++) CLS[c] = 2;
CLS[32] = 4;
CLS[9] = 4;
CLS[13] = 4;
CLS[12] = 4;
CLS[11] = 4;

const IDENT_START = 1;
const DIGIT = 2;
const HSPACE = 4;
const IDENT_PART = 3;

const TOP_KEYWORDS: readonly string[] = [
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
];

const MODE_NORMAL = 0;
const MODE_GRID = 1;
const MODE_PALETTE = 2;

class Lexer {
  readonly src: string;
  readonly n: number;
  pos = 0;
  line = 1;
  lineStart = 0;
  mode = MODE_NORMAL;
  /** Header recognition: 1-2 palette header, 3-5 sprite header. */
  hdr = 0;
  palState = 0;
  lineHasToken = false;

  count = 0;
  cap: number;
  kinds: Uint8Array;
  starts: Uint32Array;
  ends: Uint32Array;
  lines: Uint32Array;

  lineCount = 1;
  lineCap: number;
  lineStarts: Uint32Array;

  commentCount = 0;
  commentCap: number;
  commentStarts: Uint32Array;
  commentEnds: Uint32Array;
  commentBefore: Uint32Array;

  diagnostics: Diagnostic[] = [];

  constructor(src: string) {
    this.src = src;
    this.n = src.length;
    this.cap = Math.max(64, (src.length >> 2) + 8);
    this.kinds = new Uint8Array(this.cap);
    this.starts = new Uint32Array(this.cap);
    this.ends = new Uint32Array(this.cap);
    this.lines = new Uint32Array(this.cap);
    this.lineCap = Math.max(64, (src.length >> 4) + 8);
    this.lineStarts = new Uint32Array(this.lineCap);
    this.commentCap = 16;
    this.commentStarts = new Uint32Array(16);
    this.commentEnds = new Uint32Array(16);
    this.commentBefore = new Uint32Array(16);
  }

  run(): TokenStream {
    const src = this.src;
    if (this.n > 0 && src.charCodeAt(0) === 0xfeff) {
      this.pos = 1;
      this.lineStart = 1;
    }
    this.lineStarts[0] = this.lineStart;
    while (this.pos < this.n) {
      if (this.mode === MODE_NORMAL) this.normalStep();
      else if (this.mode === MODE_GRID) this.gridStep();
      else this.paletteStep();
    }
    this.push(TK.EOF, this.n, this.n);
    return {
      source: src,
      count: this.count,
      kinds: this.kinds,
      starts: this.starts,
      ends: this.ends,
      lines: this.lines,
      lineStarts: this.lineStarts,
      lineCount: this.lineCount,
      commentCount: this.commentCount,
      commentStarts: this.commentStarts,
      commentEnds: this.commentEnds,
      commentBefore: this.commentBefore,
      diagnostics: this.diagnostics,
    };
  }

  // ------------------------------------------------------------ storage

  push(kind: number, start: number, end: number): void {
    if (this.count === this.cap) this.growTokens();
    const k = this.count++;
    this.kinds[k] = kind;
    this.starts[k] = start;
    this.ends[k] = end;
    this.lines[k] = this.line;
    this.lineHasToken = true;
  }

  growTokens(): void {
    const cap = this.cap * 2;
    const kinds = new Uint8Array(cap);
    kinds.set(this.kinds);
    const starts = new Uint32Array(cap);
    starts.set(this.starts);
    const ends = new Uint32Array(cap);
    ends.set(this.ends);
    const lines = new Uint32Array(cap);
    lines.set(this.lines);
    this.kinds = kinds;
    this.starts = starts;
    this.ends = ends;
    this.lines = lines;
    this.cap = cap;
  }

  /** Records a newline at `this.pos` and moves to the next line. */
  newline(): void {
    this.pos++;
    this.line++;
    this.lineStart = this.pos;
    this.lineHasToken = false;
    this.hdr = 0;
    if (this.lineCount === this.lineCap) {
      const cap = this.lineCap * 2;
      const ls = new Uint32Array(cap);
      ls.set(this.lineStarts);
      this.lineStarts = ls;
      this.lineCap = cap;
    }
    this.lineStarts[this.lineCount++] = this.pos;
  }

  comment(): void {
    const textStart = this.pos + 2;
    const src = this.src;
    let j = textStart;
    while (j < this.n && src.charCodeAt(j) !== 10) j++;
    this.pos = j;
    let end = j;
    while (end > textStart) {
      const c = src.charCodeAt(end - 1);
      if (c === 32 || c === 9 || c === 13 || c === 12 || c === 11) end--;
      else break;
    }
    if (this.commentCount === this.commentCap) {
      const cap = this.commentCap * 2;
      const a = new Uint32Array(cap);
      a.set(this.commentStarts);
      const b = new Uint32Array(cap);
      b.set(this.commentEnds);
      const c = new Uint32Array(cap);
      c.set(this.commentBefore);
      this.commentStarts = a;
      this.commentEnds = b;
      this.commentBefore = c;
      this.commentCap = cap;
    }
    const k = this.commentCount++;
    this.commentStarts[k] = textStart;
    this.commentEnds[k] = end;
    this.commentBefore[k] = this.count;
  }

  report(code: string, message: string, start: number, len: number, hint?: string): void {
    this.diagnostics.push(
      diag("error", code, message, { line: this.line, col: start - this.lineStart + 1, len }, hint),
    );
  }

  /** True when `kw` starts at `p` and is followed by a space or tab. */
  topKeywordAt(p: number): boolean {
    const src = this.src;
    const c = src.charCodeAt(p);
    if (c < 97 || c > 122) return false;
    for (let i = 0; i < TOP_KEYWORDS.length; i++) {
      const kw = TOP_KEYWORDS[i]!;
      if (src.startsWith(kw, p)) {
        const after = src.charCodeAt(p + kw.length);
        if (after === 32 || after === 9) return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------ normal mode

  normalStep(): void {
    const src = this.src;
    const c = src.charCodeAt(this.pos);
    if (c < 128) {
      const cls = CLS[c]!;
      if (cls & HSPACE) {
        this.pos++;
        return;
      }
      if (c === 10) {
        this.newline();
        return;
      }
      if (cls & IDENT_START) {
        this.ident();
        return;
      }
      if (cls & DIGIT) {
        this.number();
        return;
      }
      const start = this.pos;
      switch (c) {
        case 34:
          this.string();
          return;
        case 47:
          if (src.charCodeAt(start + 1) === 47) {
            this.comment();
            return;
          }
          this.single(TK.Slash);
          return;
        case 123: // {
          if (this.hdr === 2) {
            this.mode = MODE_PALETTE;
            this.palState = 0;
          } else if (this.hdr === 5) {
            this.mode = MODE_GRID;
          }
          this.hdr = 0;
          this.pos++;
          this.push(TK.LBrace, start, start + 1);
          return;
        case 125:
          this.single(TK.RBrace);
          return;
        case 91:
          this.single(TK.LBracket);
          return;
        case 93:
          this.single(TK.RBracket);
          return;
        case 40:
          this.single(TK.LParen);
          return;
        case 41:
          this.single(TK.RParen);
          return;
        case 58:
          this.single(TK.Colon);
          return;
        case 44:
          this.single(TK.Comma);
          return;
        case 43:
          this.single(TK.Plus);
          return;
        case 42:
          this.single(TK.Star);
          return;
        case 37:
          this.single(TK.Percent);
          return;
        case 46:
          if (src.charCodeAt(start + 1) === 46) {
            this.pos += 2;
            this.afterToken(TK.DotDot, start, start + 2);
          } else this.single(TK.Dot);
          return;
        case 45:
          if (src.charCodeAt(start + 1) === 62) {
            this.pos += 2;
            this.afterToken(TK.Arrow, start, start + 2);
          } else this.single(TK.Minus);
          return;
        case 60:
          if (src.charCodeAt(start + 1) === 61) {
            this.pos += 2;
            this.afterToken(TK.Le, start, start + 2);
          } else this.single(TK.Lt);
          return;
        case 62:
          if (src.charCodeAt(start + 1) === 61) {
            this.pos += 2;
            this.afterToken(TK.Ge, start, start + 2);
          } else this.single(TK.Gt);
          return;
        case 33:
          if (src.charCodeAt(start + 1) === 61) {
            this.pos += 2;
            this.afterToken(TK.NotEq, start, start + 2);
            return;
          }
          break;
        case 61:
          this.equals();
          return;
        default:
          break;
      }
    }
    this.unexpected();
  }

  /** Pushes a token and advances the header state machine. */
  afterToken(kind: number, start: number, end: number): void {
    this.hdr = this.hdr === 5 ? 5 : 0;
    this.push(kind, start, end);
  }

  single(kind: number): void {
    const start = this.pos;
    this.pos++;
    this.afterToken(kind, start, start + 1);
  }

  unexpected(): void {
    const src = this.src;
    const start = this.pos;
    let end = start + 1;
    const c = src.charCodeAt(start);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = src.charCodeAt(start + 1);
      if (d >= 0xdc00 && d <= 0xdfff) end++;
    }
    this.pos = end;
    const shown = src.slice(start, end);
    this.report(
      "lex/unexpected-char",
      `unexpected character '${shown}'`,
      start,
      end - start,
      "remove it; symbols are only allowed inside strings, palettes and sprite grids",
    );
    this.afterToken(TK.Error, start, end);
  }

  ident(): void {
    const src = this.src;
    const start = this.pos;
    let j = start + 1;
    while (j < this.n) {
      const c = src.charCodeAt(j);
      if (c < 128 && CLS[c]! & IDENT_PART) j++;
      else break;
    }
    this.pos = j;
    const prev = this.hdr;
    this.hdr = 0;
    if (!this.lineHasToken) {
      const len = j - start;
      if ((len === 6 && src.startsWith("sprite", start)) || (len === 4 && src.startsWith("font", start))) this.hdr = 3;
      else if (len === 7 && src.startsWith("palette", start)) this.hdr = 1;
    } else if (prev === 1) this.hdr = 2;
    else if (prev === 3) this.hdr = 4;
    else if (prev === 5) this.hdr = 5;
    this.push(TK.Ident, start, j);
  }

  number(): void {
    const src = this.src;
    const start = this.pos;
    let j = start + 1;
    while (j < this.n) {
      const c = src.charCodeAt(j);
      if (c >= 48 && c <= 57) j++;
      else break;
    }
    // Size: digits 'x' digits
    if (src.charCodeAt(j) === 120) {
      const d = src.charCodeAt(j + 1);
      if (d >= 48 && d <= 57) {
        j += 2;
        while (j < this.n) {
          const c = src.charCodeAt(j);
          if (c >= 48 && c <= 57) j++;
          else break;
        }
        this.pos = j;
        const prev = this.hdr;
        this.hdr = prev === 4 ? 5 : prev === 5 ? 5 : 0;
        this.push(TK.Size, start, j);
        return;
      }
    }
    // Fraction: only when a digit follows the dot, so `0..100` stays a range.
    if (src.charCodeAt(j) === 46) {
      const d = src.charCodeAt(j + 1);
      if (d >= 48 && d <= 57) {
        j += 2;
        while (j < this.n) {
          const c = src.charCodeAt(j);
          if (c >= 48 && c <= 57) j++;
          else break;
        }
      }
    }
    // Exponent: only when digits follow.
    const e = src.charCodeAt(j);
    if (e === 101 || e === 69) {
      let k = j + 1;
      const s = src.charCodeAt(k);
      if (s === 43 || s === 45) k++;
      const d = src.charCodeAt(k);
      if (d >= 48 && d <= 57) {
        k++;
        while (k < this.n) {
          const c = src.charCodeAt(k);
          if (c >= 48 && c <= 57) k++;
          else break;
        }
        j = k;
      }
    }
    this.pos = j;
    this.afterToken(TK.Number, start, j);
  }

  string(): void {
    const src = this.src;
    const start = this.pos;
    let j = start + 1;
    for (;;) {
      if (j >= this.n) break;
      const c = src.charCodeAt(j);
      if (c === 34) {
        j++;
        this.pos = j;
        this.afterToken(TK.String, start, j);
        return;
      }
      if (c === 10) break;
      if (c === 92 && j + 1 < this.n && src.charCodeAt(j + 1) !== 10) j += 2;
      else j++;
    }
    this.pos = j;
    this.report(
      "lex/unterminated-string",
      "string is missing its closing quote",
      start,
      j - start,
      'add a closing " at the end of the line',
    );
    this.afterToken(TK.Error, start, j);
  }

  /** Handles `=`, `==`, and the palette char that may follow `=` directly, as in `fill=.`. */
  equals(): void {
    const src = this.src;
    const start = this.pos;
    if (src.charCodeAt(start + 1) === 61) {
      this.pos += 2;
      this.afterToken(TK.EqEq, start, start + 2);
      return;
    }
    this.pos++;
    this.afterToken(TK.Equals, start, start + 1);
    if (this.pos >= this.n) return;
    const c = src.charCodeAt(this.pos);
    let isChar = false;
    if (c >= 128) {
      isChar = true;
    } else if (c > 32 && c !== 127) {
      const cls = CLS[c]!;
      if (!(cls & (IDENT_START | DIGIT))) {
        if (c === 123 || c === 125 || c === 34 || c === 47 || c === 35 || c === 61) isChar = false;
        else if (c === 45) {
          const d = src.charCodeAt(this.pos + 1);
          isChar = !(d >= 48 && d <= 57);
        } else isChar = true;
      }
    }
    if (isChar) {
      const p = this.pos;
      let end = p + 1;
      if (c >= 0xd800 && c <= 0xdbff) {
        const d = src.charCodeAt(p + 1);
        if (d >= 0xdc00 && d <= 0xdfff) end++;
      }
      this.pos = end;
      this.afterToken(TK.PChar, p, end);
    }
  }

  // ------------------------------------------------------------ grid mode

  gridStep(): void {
    const src = this.src;
    const n = this.n;
    let p = this.pos;
    for (;;) {
      const c = src.charCodeAt(p);
      if (c < 128 && CLS[c]! & HSPACE) p++;
      else break;
    }
    this.pos = p;
    if (p >= n) return;
    const c = src.charCodeAt(p);
    if (c === 10) {
      this.newline();
      return;
    }
    if (c === 47 && src.charCodeAt(p + 1) === 47) {
      this.comment();
      return;
    }
    if (p === this.lineStart && this.topKeywordAt(p)) {
      // A closing brace is missing: let the normal lexer see the next declaration.
      this.mode = MODE_NORMAL;
      return;
    }
    if (c === 125) {
      this.pos = p + 1;
      this.mode = MODE_NORMAL;
      this.push(TK.RBrace, p, p + 1);
      return;
    }
    if (c === 45 && src.charCodeAt(p + 1) === 45 && src.charCodeAt(p + 2) === 45) {
      const after = src.charCodeAt(p + 3);
      if (p + 3 >= n || after === 10 || after === 32 || after === 9 || after === 13 || after === 47) {
        this.pos = p + 3;
        this.push(TK.FrameSep, p, p + 3);
        return;
      }
    }
    let j = p;
    while (j < n) {
      const d = src.charCodeAt(j);
      if (d === 32 || d === 9 || d === 10 || d === 13 || d === 12 || d === 11) break;
      if (d === 47 && src.charCodeAt(j + 1) === 47) break;
      j++;
    }
    this.pos = j;
    this.push(TK.Row, p, j);
  }

  // ------------------------------------------------------------ palette mode

  paletteStep(): void {
    const src = this.src;
    const n = this.n;
    let p = this.pos;
    for (;;) {
      const c = src.charCodeAt(p);
      if (c < 128 && CLS[c]! & HSPACE) p++;
      else break;
    }
    this.pos = p;
    if (p >= n) return;
    const c = src.charCodeAt(p);
    if (c === 10) {
      this.palState = 0;
      this.newline();
      return;
    }
    if (c === 47 && src.charCodeAt(p + 1) === 47) {
      this.comment();
      return;
    }
    if (p === this.lineStart && this.topKeywordAt(p)) {
      this.mode = MODE_NORMAL;
      return;
    }
    if (c === 125) {
      this.pos = p + 1;
      this.mode = MODE_NORMAL;
      this.push(TK.RBrace, p, p + 1);
      return;
    }
    if (this.palState === 0) {
      let end = p + 1;
      if (c >= 0xd800 && c <= 0xdbff) {
        const d = src.charCodeAt(p + 1);
        if (d >= 0xdc00 && d <= 0xdfff) end++;
      }
      this.pos = end;
      this.palState = 1;
      this.push(TK.PChar, p, end);
      return;
    }
    // expecting a color
    this.palState = 0;
    if (c === 35) {
      let j = p + 1;
      while (j < n) {
        const d = src.charCodeAt(j);
        if (d < 128 && CLS[d]! & IDENT_PART) j++;
        else break;
      }
      this.pos = j;
      this.push(TK.Color, p, j);
    } else if (c < 128 && CLS[c]! & IDENT_START) {
      let j = p + 1;
      while (j < n) {
        const d = src.charCodeAt(j);
        if (d < 128 && CLS[d]! & IDENT_PART) j++;
        else break;
      }
      this.pos = j;
      this.push(TK.Ident, p, j);
    }
    // otherwise: the line has no color; the next loop reads the next entry's char.
  }
}

/**
 * Tokenizes a `.grd` source. Never throws.
 *
 * @example
 * const ts = lex("griddle 1");
 * ts.kinds[0] === TK.Ident; // `griddle`
 * ts.kinds[1] === TK.Number; // `1`
 */
export function lex(source: string): TokenStream {
  return new Lexer(source).run();
}

/** Returns the text of token `i`. Allocates one string; call only when the text is needed. */
export function tokenText(ts: TokenStream, i: number): string {
  return ts.source.slice(ts.starts[i]!, ts.ends[i]!);
}

/**
 * Converts a source offset to a 1-based line and column using binary search over line starts.
 *
 * @example
 * lineColAt(lex("a\nbc"), 3); // { line: 2, col: 2 }
 */
export function lineColAt(ts: TokenStream, offset: number): { line: number; col: number } {
  let lo = 0;
  let hi = ts.lineCount - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ts.lineStarts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, col: offset - ts.lineStarts[lo]! + 1 };
}
