/**
 * Syntax highlighting by single-pass tokenization (design-system.md: never chain regex replacements over HTML). Each
 * function walks the source once and returns tokens; the view renders them as text nodes in `<span>`s, so nothing is
 * ever built as an HTML string and source text cannot inject markup. The tokens always concatenate to the source.
 */

/** Token classes, named after the `pre.src` rules of the design system. */
export type TokenClass = "k" | "c" | "b" | "d" | "s" | "n" | "";

/** One piece of source text and its class (`""` is plain). */
export interface Token {
  text: string;
  cls: TokenClass;
}

const GRD_KEYWORDS = new Set([
  "griddle", "palette", "sprite", "nineslice", "viewmodel", "script", "artboard", "prefab", "timeline", "machine", "state", "initial",
  "camera", "rect", "text", "progress", "group", "physics", "bind", "at", "size", "fill", "from", "palette", "fps", "loop", "range",
  "when", "on", "after", "end", "play", "ms", "not", "and", "or", "true", "false", "disabled", "bg", "label", "number", "bool", "trigger",
  "transparent", "gravity", "scale", "rate", "layers", "deterministic", "top", "right", "bottom", "left", "stretch", "tile", "align", "color",
]);

const TS_KEYWORDS = new Set([
  "import", "export", "from", "class", "extends", "implements", "const", "let", "var", "function", "return", "if", "else", "for", "while", "new",
  "this", "type", "interface", "private", "public", "protected", "readonly", "static", "true", "false", "null", "undefined", "void", "as", "of",
  "in", "typeof", "async", "await", "switch", "case", "break", "continue", "default", "throw", "try", "catch", "finally",
]);

const isDigit = (c: number): boolean => c >= 48 && c <= 57;
const isIdentStart = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
const isIdent = (c: number): boolean => isIdentStart(c) || isDigit(c);

function push(out: Token[], text: string, cls: TokenClass): void {
  if (text === "") return;
  const last = out[out.length - 1];
  if (last !== undefined && last.cls === cls) last.text += text;
  else out.push({ text, cls });
}

/**
 * Tokenizes `.grd` source: comments (`//`), strings, numbers and `#rrggbb` colors, keywords, and PascalCase names
 * (components, view models, prefabs) as references. Sprite grids are plain text.
 *
 * @example
 * highlightGrd('rect floor at 0,54 // ground').map((t) => t.cls); // ["k", "", "k", "", "n", "", "n", "", "c"]
 */
export function highlightGrd(src: string): Token[] {
  const out: Token[] = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const c = src.charCodeAt(i);
    if (c === 47 && src.charCodeAt(i + 1) === 47) {
      let j = i;
      while (j < n && src.charCodeAt(j) !== 10) j++;
      push(out, src.slice(i, j), "c");
      i = j;
    } else if (c === 34) {
      let j = i + 1;
      while (j < n && src.charCodeAt(j) !== 34 && src.charCodeAt(j) !== 10) j++;
      if (src.charCodeAt(j) === 34) j++;
      push(out, src.slice(i, j), "s");
      i = j;
    } else if (c === 35) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-F]/.test(src[j]!)) j++;
      push(out, src.slice(i, j), j > i + 1 ? "n" : "");
      i = j;
    } else if (isDigit(c)) {
      let j = i;
      while (j < n && (isDigit(src.charCodeAt(j)) || src.charCodeAt(j) === 46)) j++;
      push(out, src.slice(i, j), "n");
      i = j;
    } else if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n && isIdent(src.charCodeAt(j))) j++;
      const word = src.slice(i, j);
      const first = word.charCodeAt(0);
      push(out, word, GRD_KEYWORDS.has(word) ? "k" : first >= 65 && first <= 90 ? "b" : "");
      i = j;
    } else {
      push(out, src[i]!, "");
      i++;
    }
  }
  return out;
}

/**
 * Tokenizes TypeScript: comments, strings (including template literals, as one string token), numbers, keywords,
 * `@field` and other decorators, and PascalCase names (classes, types).
 *
 * @example
 * highlightTs("@field() speed = 48;").map((t) => t.cls); // ["d", "", "", "n", ""]
 */
export function highlightTs(src: string): Token[] {
  const out: Token[] = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const c = src.charCodeAt(i);
    if (c === 47 && src.charCodeAt(i + 1) === 47) {
      let j = i;
      while (j < n && src.charCodeAt(j) !== 10) j++;
      push(out, src.slice(i, j), "c");
      i = j;
    } else if (c === 47 && src.charCodeAt(i + 1) === 42) {
      let j = i + 2;
      while (j < n && !(src.charCodeAt(j) === 42 && src.charCodeAt(j + 1) === 47)) j++;
      j = Math.min(n, j + 2);
      push(out, src.slice(i, j), "c");
      i = j;
    } else if (c === 34 || c === 39 || c === 96) {
      let j = i + 1;
      while (j < n && src.charCodeAt(j) !== c && (c === 96 || src.charCodeAt(j) !== 10)) {
        if (src.charCodeAt(j) === 92) j++;
        j++;
      }
      j = Math.min(n, j + 1);
      push(out, src.slice(i, j), "s");
      i = j;
    } else if (c === 64 && isIdentStart(src.charCodeAt(i + 1))) {
      let j = i + 1;
      while (j < n && isIdent(src.charCodeAt(j))) j++;
      push(out, src.slice(i, j), "d");
      i = j;
    } else if (isDigit(c)) {
      let j = i;
      while (j < n && (isIdent(src.charCodeAt(j)) || src.charCodeAt(j) === 46)) j++;
      push(out, src.slice(i, j), "n");
      i = j;
    } else if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n && isIdent(src.charCodeAt(j))) j++;
      const word = src.slice(i, j);
      const first = word.charCodeAt(0);
      push(out, word, TS_KEYWORDS.has(word) ? "k" : first >= 65 && first <= 90 ? "b" : "");
      i = j;
    } else {
      push(out, src[i]!, "");
      i++;
    }
  }
  return out;
}

/** Splits tokens into lines (a token that spans a line break, a comment or a template string, is cut at it). */
export function splitLines(tokens: readonly Token[]): Token[][] {
  const lines: Token[][] = [[]];
  for (const t of tokens) {
    const parts = t.text.split("\n");
    parts.forEach((part, k) => {
      if (k > 0) lines.push([]);
      if (part !== "") lines[lines.length - 1]!.push({ text: part, cls: t.cls });
    });
  }
  return lines;
}
