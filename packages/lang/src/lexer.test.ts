import { describe, expect, it } from "vitest";
import { lex, lineColAt, TK, tokenText, type TokenStream } from "./lexer";

const NAMES = Object.fromEntries(Object.entries(TK).map(([k, v]) => [v, k])) as Record<number, string>;

/** `Kind:text` for every token except EOF. */
function toks(src: string): string[] {
  const ts = lex(src);
  const out: string[] = [];
  for (let i = 0; i < ts.count - 1; i++) out.push(`${NAMES[ts.kinds[i]!]}:${tokenText(ts, i)}`);
  return out;
}

function comments(ts: TokenStream): string[] {
  const out: string[] = [];
  for (let i = 0; i < ts.commentCount; i++) out.push(ts.source.slice(ts.commentStarts[i], ts.commentEnds[i]));
  return out;
}

describe("lexer: token kinds", () => {
  it("lexes identifiers, numbers and sizes", () => {
    expect(toks("griddle 1 ghost_2 _x 96x64 12 0.5 1e3 2.5e-2")).toEqual([
      "Ident:griddle",
      "Number:1",
      "Ident:ghost_2",
      "Ident:_x",
      "Size:96x64",
      "Number:12",
      "Number:0.5",
      "Number:1e3",
      "Number:2.5e-2",
    ]);
  });

  it("does not swallow `..` into a number", () => {
    expect(toks("0..100")).toEqual(["Number:0", "DotDot:..", "Number:100"]);
  });

  it("lexes `16f` and `500ms` as number plus unit identifier", () => {
    expect(toks("16f 500ms")).toEqual(["Number:16", "Ident:f", "Number:500", "Ident:ms"]);
  });

  it("does not treat a trailing `e` as an exponent", () => {
    expect(toks("3e")).toEqual(["Number:3", "Ident:e"]);
  });

  it("lexes strings including escaped quotes", () => {
    expect(toks('"a \\"b\\" c"')).toEqual(['String:"a \\"b\\" c"']);
  });

  it("lexes all punctuation and operators", () => {
    const kinds = lex("{ } [ ] ( ) : , . .. = == != < <= > >= + - * / % ->");
    const got: string[] = [];
    for (let i = 0; i < kinds.count - 1; i++) got.push(NAMES[kinds.kinds[i]!]!);
    expect(got).toEqual([
      "LBrace",
      "RBrace",
      "LBracket",
      "RBracket",
      "LParen",
      "RParen",
      "Colon",
      "Comma",
      "Dot",
      "DotDot",
      "Equals",
      "EqEq",
      "NotEq",
      "Lt",
      "Le",
      "Gt",
      "Ge",
      "Plus",
      "Minus",
      "Star",
      "Slash",
      "Percent",
      "Arrow",
    ]);
  });

  it("ends every stream with EOF", () => {
    const ts = lex("");
    expect(ts.count).toBe(1);
    expect(ts.kinds[0]).toBe(TK.EOF);
    const ts2 = lex("a");
    expect(ts2.kinds[ts2.count - 1]).toBe(TK.EOF);
  });

  it("lexes a palette char right after `=` as PChar", () => {
    expect(toks("fill=. bg=k color=5 fill=* x=-5 y=-")).toEqual([
      "Ident:fill",
      "Equals:=",
      "PChar:.",
      "Ident:bg",
      "Equals:=",
      "Ident:k",
      "Ident:color",
      "Equals:=",
      "Number:5",
      "Ident:fill",
      "Equals:=",
      "PChar:*",
      "Ident:x",
      "Equals:=",
      "Minus:-",
      "Number:5",
      "Ident:y",
      "Equals:=",
      "PChar:-",
    ]);
  });

  it("keeps `= value` with a space as a plain Equals", () => {
    expect(toks("hp: number = 72")).toEqual(["Ident:hp", "Colon::", "Ident:number", "Equals:=", "Number:72"]);
  });
});

describe("lexer: error tokens", () => {
  it("reports unexpected characters with their position", () => {
    const ts = lex("a @ b");
    expect(ts.kinds[1]).toBe(TK.Error);
    expect(ts.diagnostics).toHaveLength(1);
    expect(ts.diagnostics[0]).toMatchObject({ code: "lex/unexpected-char", severity: "error", span: { line: 1, col: 3, len: 1 } });
  });

  it("treats a lone `!` and `#` as errors", () => {
    expect(lex("!").kinds[0]).toBe(TK.Error);
    expect(lex("#fff").kinds[0]).toBe(TK.Error);
  });

  it("consumes a surrogate pair as one error token", () => {
    const ts = lex("\u{1F47B}");
    expect(ts.kinds[0]).toBe(TK.Error);
    expect(ts.ends[0]! - ts.starts[0]!).toBe(2);
  });

  it("reports an unterminated string up to the end of the line", () => {
    const ts = lex('"abc\nnext');
    expect(ts.kinds[0]).toBe(TK.Error);
    expect(ts.diagnostics[0]).toMatchObject({ code: "lex/unterminated-string", span: { line: 1, col: 1, len: 4 } });
    expect(ts.kinds[1]).toBe(TK.Ident);
    expect(ts.lines[1]).toBe(2);
  });

  it("reports a string cut by the end of file", () => {
    const ts = lex('"abc');
    expect(ts.diagnostics[0]?.code).toBe("lex/unterminated-string");
  });
});

describe("lexer: positions and trivia", () => {
  it("tracks lines and columns", () => {
    const ts = lex("ab\n  cd\r\nef");
    expect(Array.from(ts.lines.subarray(0, ts.count))).toEqual([1, 2, 3, 3]);
    expect(lineColAt(ts, ts.starts[1]!)).toEqual({ line: 2, col: 3 });
    expect(lineColAt(ts, ts.starts[2]!)).toEqual({ line: 3, col: 1 });
    expect(ts.lineCount).toBe(3);
  });

  it("keeps comments as trivia, not tokens", () => {
    const ts = lex("// one\nfoo // two  \n//three");
    expect(toks("// one\nfoo // two  \n//three")).toEqual(["Ident:foo"]);
    expect(comments(ts)).toEqual([" one", " two", "three"]);
    expect(Array.from(ts.commentBefore.subarray(0, 3))).toEqual([0, 1, 1]);
  });

  it("skips a byte order mark", () => {
    const ts = lex("\uFEFFgriddle 1");
    expect(ts.starts[0]).toBe(1);
    expect(lineColAt(ts, 1)).toEqual({ line: 1, col: 1 });
  });

  it("grows token storage for large inputs", () => {
    const src = "a ".repeat(50_000);
    const ts = lex(src);
    expect(ts.count).toBe(50_001);
    expect(ts.kinds[49_999]).toBe(TK.Ident);
  });
});

describe("lexer: grid mode", () => {
  const sprite = "sprite ghost 4x2 palette=p fps=4 {\n  ab.c\n  ---\n  .abc // note\n}\nafter";

  it("lexes rows and frame separators", () => {
    expect(toks(sprite)).toEqual([
      "Ident:sprite",
      "Ident:ghost",
      "Size:4x2",
      "Ident:palette",
      "Equals:=",
      "Ident:p",
      "Ident:fps",
      "Equals:=",
      "Number:4",
      "LBrace:{",
      "Row:ab.c",
      "FrameSep:---",
      "Row:.abc",
      "RBrace:}",
      "Ident:after",
    ]);
  });

  it("keeps symbols, digits and quotes inside rows as raw text", () => {
    expect(toks("sprite a 6x1 {\n  1-=*@_\n}")).toContain("Row:1-=*@_");
  });

  it("splits several rows on one line and closes on a same-line brace", () => {
    expect(toks("sprite a 2x2 { kk kk }").slice(3)).toEqual(["LBrace:{", "Row:kk", "Row:kk", "RBrace:}"]);
  });

  it("does not enter grid mode for sprite nodes", () => {
    expect(toks("  sprite ghost at 1,2 {\n  Foo { }\n}")).not.toContain("Row:Foo");
  });

  it("does not enter grid mode for `from` sprites", () => {
    expect(toks('sprite a 8x8 from "a.png"\nfoo')).toEqual(["Ident:sprite", "Ident:a", "Size:8x8", "Ident:from", 'String:"a.png"', "Ident:foo"]);
  });

  it("leaves grid mode at a column-1 declaration keyword when the brace is missing", () => {
    const got = toks("sprite a 2x1 {\n  kk\nartboard Hud 4x4 {\n}");
    expect(got).toContain("Ident:artboard");
    expect(got).toContain("Size:4x4");
  });

  it("treats a comment line inside a grid as trivia", () => {
    const ts = lex("sprite a 2x1 {\n  // hi\n  kk\n}");
    expect(comments(ts)).toEqual([" hi"]);
  });
});

describe("lexer: palette mode", () => {
  it("lexes char/color pairs with symbol chars", () => {
    expect(toks("palette p {\n  . transparent\n  k #1a1c2c\n  - #FFFFFF80\n  = #000000\n}")).toEqual([
      "Ident:palette",
      "Ident:p",
      "LBrace:{",
      "PChar:.",
      "Ident:transparent",
      "PChar:k",
      "Color:#1a1c2c",
      "PChar:-",
      "Color:#FFFFFF80",
      "PChar:=",
      "Color:#000000",
      "RBrace:}",
    ]);
  });

  it("supports a one-line palette", () => {
    expect(toks("palette p { a #000000 b #ffffff }").slice(3)).toEqual([
      "PChar:a",
      "Color:#000000",
      "PChar:b",
      "Color:#ffffff",
      "RBrace:}",
    ]);
  });

  it("lexes forbidden chars as PChar so the validator can report them", () => {
    expect(toks("palette p {\n  { #000000\n  \" #000000\n}")).toContain("PChar:{");
  });

  it("emits two PChars when a color is missing", () => {
    expect(toks("palette p {\n  a\n  b #000000\n}").slice(3, 6)).toEqual(["PChar:a", "PChar:b", "Color:#000000"]);
  });

  it("leaves palette mode at a column-1 keyword when the brace is missing", () => {
    expect(toks("palette p {\n  a #000000\nviewmodel M {\n}")).toContain("Ident:viewmodel");
  });
});
