import { describe, expect, it } from "vitest";
import { BUILTIN_SCHEMAS } from "./builtin-schemas";
import { formatNumber, print, printExpr, printValue } from "./printer";
import { parse } from "./parser";
import { createRegistry } from "./schema";
import { EXAMPLE_SCRIPT_SCHEMAS } from "./test-script-schemas";
import { stripSpans } from "./ast";
import type { Expr, SceneNode } from "./ast";

const REG = createRegistry(BUILTIN_SCHEMAS, EXAMPLE_SCRIPT_SCHEMAS);

function canon(src: string, reg = REG): string {
  return print(parse(src).file, reg);
}

describe("printer: canonical layout", () => {
  it("normalizes whitespace, indentation and blank lines", () => {
    const src = 'griddle   1\npalette   p {\n k    #FF00AA\n . transparent\n}\n\n\n\nscript   "a.ts"\n   script "b.ts"';
    expect(canon(src)).toBe('griddle 1\n\npalette p {\n  k  #ff00aa\n  .  transparent\n}\n\nscript "a.ts"\nscript "b.ts"\n');
  });

  it("aligns nineslice names within a run and separates other declarations with a blank line", () => {
    const src = "griddle 1\nnineslice panel { top 2 right 2 bottom 2 left 2 fill stretch }\nnineslice bar { top 1 right 1 bottom 1 left 1 }\nscript \"a.ts\"";
    expect(canon(src)).toBe(
      "griddle 1\n\nnineslice panel { top 2 right 2 bottom 2 left 2 fill stretch }\nnineslice bar   { top 1 right 1 bottom 1 left 1 }\n\nscript \"a.ts\"\n",
    );
  });

  it("prints sprites with frames and options", () => {
    const src = "griddle 1\nsprite a 2x1 fps=4 palette=p {\n kk\n ---\n .k\n}\nsprite b 8x8 from \"b.png\"";
    expect(canon(src)).toBe('griddle 1\n\nsprite a 2x1 palette=p fps=4 {\n  kk\n  ---\n  .k\n}\n\nsprite b 8x8 from "b.png"\n');
  });

  it("prints view models, artboards and nodes in every form", () => {
    const src = `griddle 1
viewmodel P { hp: number = 72 range 0..100  n: text = "a"  t: trigger }
artboard Hud 96x64 bg=k {
camera main { Camera { } }
rect floor at 0,54 size 96x10 fill=s
sprite moon at 6,6
nineslice d: panel at 28,6 size 62x20 { text m align center color=y bind P.n }
text hp at 28,33 "HP"
progress f: fill bind P.hp / 100
group g
}`;
    expect(canon(src)).toBe(`griddle 1

viewmodel P {
  hp: number = 72 range 0..100
  n: text = "a"
  t: trigger
}

artboard Hud 96x64 bg=k {
  camera main {
    Camera { }
  }
  rect floor at 0,54 size 96x10 fill=s
  sprite moon at 6,6
  nineslice d: panel at 28,6 size 62x20 {
    text m align center color=y bind P.n
  }
  text hp at 28,33 "HP"
  progress f: fill bind P.hp / 100
  group g
}
`);
  });

  it("prints components one per line, fields separated by two spaces, with disabled", () => {
    const src = "griddle 1\nprefab B: bat {\n RigidBody{body:kinematic}\n BoxCollider disabled {width:7 height:5 sensor:true}\n}";
    expect(canon(src)).toBe(
      "griddle 1\n\nprefab B: bat {\n  RigidBody { body: kinematic }\n  BoxCollider disabled { width: 7  height: 5  sensor: true }\n}\n",
    );
  });

  it("aligns timeline tracks and machine columns", () => {
    const src = `griddle 1
timeline t 16f fps=8 loop {
 ghost.frame 0:0 4:1
 moon.y 0:0
 empty.x
}
machine M {
 initial idle
 state idle { play a }
 state hurt { }
 * -> hurt on P.t
 idle -> idle after 500ms
 hurt -> idle after end
 idle -> hurt when P.hp < 25
}`;
    expect(canon(src)).toBe(`griddle 1

timeline t 16f fps=8 loop {
  ghost.frame  0:0  4:1
  moon.y       0:0
  empty.x
}

machine M {
  initial idle
  state idle { play a }
  state hurt { }

  *    -> hurt on P.t
  idle -> idle after 500ms
  hurt -> idle after end
  idle -> hurt when P.hp < 25
}
`);
  });
});

describe("printer: sprite nodes", () => {
  it("writes the shorthand when the id is the sprite name and the explicit form otherwise", () => {
    const src = "griddle 1\nartboard A 8x8 {\n  sprite ghost at 1,2\n  sprite ghost: ghost at 3,4\n  sprite ghost_b: ghost at 5,6\n  sprite moon: moon at 0,0\n}";
    expect(canon(src)).toBe(
      "griddle 1\n\nartboard A 8x8 {\n  sprite ghost at 1,2\n  sprite ghost at 3,4\n  sprite ghost_b: ghost at 5,6\n  sprite moon at 0,0\n}\n",
    );
  });

  it("round-trips two nodes sharing one sprite", () => {
    const src = "griddle 1\n\nartboard A 8x8 {\n  sprite a: ghost at 1,2 {\n    Foo { }\n  }\n  sprite b: ghost at 3,4\n}\n";
    const first = parse(src);
    expect(first.diagnostics).toEqual([]);
    expect(print(first.file)).toBe(src);
    expect(stripSpans(parse(print(first.file)).file)).toEqual(stripSpans(first.file));
  });
});

describe("printer: trailing and list-item comments", () => {
  it("prints comments before a closing brace and keeps them stable", () => {
    const src = `griddle 1

palette p {
  // entry
  k  #000000
  // end of palette
}

artboard A 8x8 {
  group g {
    Foo {
      // field
      a: 1
      b: 2
      // end of component
    }
    // end of group
  }
  // end of artboard
}

machine M {
  // init
  initial a
  // state
  state a {
    play t
    // end of state
  }

  // transition
  a -> a after end
  // end of machine
}
`;
    const first = parse(src);
    expect(first.diagnostics).toEqual([]);
    expect(print(first.file)).toBe(src);
  });

  it("opens braces for a node whose only content is a trailing comment", () => {
    const src = "griddle 1\n\nartboard A 8x8 {\n  group g {\n    // only a comment\n  }\n}\n";
    expect(canon(src)).toBe(src);
  });

  it("writes a component with comments one field per line, and keeps a commented default field", () => {
    const src = "griddle 1\nprefab P: s {\n BoxCollider {\n  // keep me\n  width: 8\n  height: 5\n }\n}";
    expect(canon(src)).toBe("griddle 1\n\nprefab P: s {\n  BoxCollider {\n    // keep me\n    width: 8\n    height: 5\n  }\n}\n");
  });

  it("writes a nineslice with trailing comments on several lines", () => {
    const src = "griddle 1\nnineslice a { top 1 right 1 bottom 1 left 1\n // note\n}";
    expect(canon(src)).toBe("griddle 1\n\nnineslice a {\n  top 1 right 1 bottom 1 left 1\n  // note\n}\n");
  });
});

describe("printer: comments (R13.5)", () => {
  it("keeps leading comments on declarations, nodes and components, plus header and trailing comments", () => {
    const src = `// header
griddle 1

// about p
palette p { }

artboard A 8x8 {
  // node note
  group g {
    // component note
    Foo { }
  }
}
// the end`;
    const out = canon(src);
    expect(out).toBe(`// header
griddle 1

// about p
palette p {
}

artboard A 8x8 {
  // node note
  group g {
    // component note
    Foo { }
  }
}

// the end
`);
    expect(stripSpans(parse(out).file)).toEqual(stripSpans(parse(src).file));
  });

  it("keeps comment text exactly, including spacing", () => {
    const src = "griddle 1\n//   spaced\n//\n//tight\nscript \"a.ts\"\n";
    expect(canon(src)).toBe("griddle 1\n\n//   spaced\n//\n//tight\nscript \"a.ts\"\n");
  });
});

describe("printer: default elision (R8.3)", () => {
  it("drops fields equal to the default and orders the rest by schema", () => {
    const src = "griddle 1\nprefab P: s {\n BoxCollider { sensor: true  width: 8  height: 5  friction: 0.5 }\n}";
    expect(canon(src)).toBe("griddle 1\n\nprefab P: s {\n  BoxCollider { height: 5  sensor: true }\n}\n");
  });

  it("keeps unknown fields after the known ones", () => {
    const src = "griddle 1\nprefab P: s {\n BoxCollider { zzz: 1  height: 5 }\n}";
    expect(canon(src)).toBe("griddle 1\n\nprefab P: s {\n  BoxCollider { height: 5  zzz: 1 }\n}\n");
  });

  it("prints every present field when no registry is given", () => {
    const src = "griddle 1\nprefab P: s {\n BoxCollider { width: 8 }\n}";
    expect(print(parse(src).file)).toContain("BoxCollider { width: 8 }");
    expect(canon(src)).toContain("BoxCollider { }");
  });
});

describe("printer: values and numbers", () => {
  it("formats numbers so they lex back to the same value", () => {
    for (const n of [0, -0, 1, -1.5, 0.18, 1e21, 1e-7, 5e-324, Number.MAX_VALUE, Infinity, -Infinity]) {
      expect(Object.is(Number(formatNumber(n)), n)).toBe(true);
    }
    expect(formatNumber(NaN)).toBe("0");
  });

  it("prints every value form", () => {
    expect(printValue({ t: "num", v: 1.5 })).toBe("1.5");
    expect(printValue({ t: "bool", v: true })).toBe("true");
    expect(printValue({ t: "ident", v: "fixed" })).toBe("fixed");
    expect(printValue({ t: "str", v: 'a"b\\c\n\t\u0001' })).toBe('"a\\"b\\\\c\\n\\t\\u{1}"');
    expect(printValue({ t: "vec", x: -1, y: 2 })).toBe("-1,2");
    expect(printValue({ t: "list", items: [{ t: "num", v: 1 }, { t: "vec", x: 2, y: 3 }] })).toBe("[1, 2,3]");
  });
});

describe("printer: expression parentheses", () => {
  const bindOf = (src: string): Expr => {
    const n: SceneNode = (parse(`griddle 1\nartboard A 1x1 {\n  text t bind ${src}\n}`).file.decls[0] as { nodes: SceneNode[] }).nodes[0]!;
    return n.bind!;
  };
  const roundTrip = (src: string): string => printExpr(bindOf(src));

  it("keeps only the parentheses that matter", () => {
    expect(roundTrip("(a.b)")).toBe("a.b");
    expect(roundTrip("((a.b + 1)) * 2")).toBe("(a.b + 1) * 2");
    expect(roundTrip("a.b + (1 * 2)")).toBe("a.b + 1 * 2");
    expect(roundTrip("a.b - (1 + 2)")).toBe("a.b - (1 + 2)");
    expect(roundTrip("(a.b - 1) - 2")).toBe("a.b - 1 - 2");
    expect(roundTrip("not (a.b and c.d)")).toBe("not (a.b and c.d)");
    expect(roundTrip("(not a.b) and c.d")).toBe("not a.b and c.d");
    expect(roundTrip("-(a.b + 1)")).toBe("-(a.b + 1)");
    expect(roundTrip("-(5)")).toBe("-(5)");
    expect(roundTrip("(a.b < 1) == (c.d < 2)")).toBe("a.b < 1 == (c.d < 2)");
    expect(roundTrip("a.b < (1 < 2)")).toBe("a.b < (1 < 2)");
  });

  it("is idempotent on its own output", () => {
    for (const src of ["a.b - (c.d - 1)", "not (a.b or c.d) and e.f", "-(-a.b)", "a.b * -(2)", "\"x {a.b} y {{z}}\""]) {
      const once = roundTrip(src);
      expect(roundTrip(once)).toBe(once);
    }
  });

  it("escapes braces and quotes in strings and templates", () => {
    expect(roundTrip('"a {{b}} \\"c\\""')).toBe('"a {{b}} \\"c\\""');
    expect(roundTrip('"{a.b}!"')).toBe('"{a.b}!"');
  });
});

describe("printer: robustness", () => {
  it("prints partial ASTs from erroneous input without throwing", () => {
    const { file } = parse("griddle 1\nartboard A 8x8 {\n  rect r\n  text\n  nineslice\n}\nprefab\nmachine {\ntimeline");
    expect(() => print(file, REG)).not.toThrow();
  });

  it("writes the current version when the header was missing", () => {
    const { file } = parse("palette p { }");
    expect(print(file).startsWith("griddle 1\n")).toBe(true);
  });
});

describe("printer: artboard physics settings", () => {
  it("prints the block first, one line, in a fixed order", () => {
    const src = "griddle 1\nartboard A 8x8 {\n group g\n physics { layers [default,  player] deterministic true rate 60 scale 16 gravity 0,300 }\n}";
    expect(canon(src)).toBe(
      "griddle 1\n\nartboard A 8x8 {\n  physics { gravity 0,300  scale 16  rate 60  layers [default, player]  deterministic true }\n  group g\n}\n",
    );
  });

  it("prints an empty block and keeps comments", () => {
    expect(canon("griddle 1\nartboard A 8x8 {\n physics { }\n}")).toBe("griddle 1\n\nartboard A 8x8 {\n  physics { }\n}\n");
    const withComments = "griddle 1\n\nartboard A 8x8 {\n  // gravity of the moon\n  physics {\n    gravity 0,50\n    // more later\n  }\n}\n";
    expect(canon(withComments)).toBe(withComments);
  });

  it("is idempotent", () => {
    const once = canon("griddle 1\nartboard A 8x8 { physics { scale 8 gravity -1,2.5 layers [a] } }");
    expect(canon(once)).toBe(once);
  });
});
