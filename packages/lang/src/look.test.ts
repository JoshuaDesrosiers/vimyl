import { describe, expect, it } from "vitest";
import { parse } from "./parser";
import { print } from "./printer";
import { validate } from "./validator";
import { animatableProps } from "./validator";
import type { ArtboardNode } from "./ast";

const SRC = `griddle 1
palette p {
  k #000000
  w #ffffff
}
viewmodel V {
  hp: number = 1
}
artboard A 8x8 {
  rect r at 0,0 size 2x2 fill=k opacity=0.5 blend=add
  text t at 1,1 "hi" bind hp opacity=0.25
  group g blend=multiply {
    rect s at 0,0 size 1x1 fill=w
  }
}
`;

describe("opacity and blend", () => {
  it("parses on every node, after the form and after a bind", () => {
    const r = parse(SRC);
    expect(r.diagnostics).toEqual([]);
    const nodes = (r.file.decls.find((d) => d.kind === "artboard") as ArtboardNode).nodes;
    expect(nodes[0]!.props.opacity).toEqual({ t: "num", v: 0.5 });
    expect(nodes[0]!.props.blend).toEqual({ t: "ident", v: "add" });
    expect(nodes[1]!.props.opacity).toEqual({ t: "num", v: 0.25 });
    expect(nodes[1]!.bind).not.toBeNull();
    expect(nodes[2]!.props.blend).toEqual({ t: "ident", v: "multiply" });
  });

  it("prints back what it parsed", () => {
    const once = print(parse(SRC).file);
    expect(once).toContain("rect r at 0,0 size 2x2 fill=k opacity=0.5 blend=add");
    expect(once).toContain("group g blend=multiply {");
    expect(print(parse(once).file)).toBe(once);
  });

  it("opacity is animatable on every node type", () => {
    for (const t of ["group", "rect", "sprite", "text", "nineslice", "progress"] as const) {
      expect(animatableProps(t).some((p) => p.prop === "opacity" && p.kind === "number")).toBe(true);
    }
  });

  it("rejects out-of-range opacity and unknown blend modes", () => {
    const bad = SRC.replace("opacity=0.5", "opacity=1.5").replace("blend=add", "blend=overlay");
    const codes = validate(parse(bad).file).map((d) => d.code);
    expect(codes).toContain("grd/opacity-range");
    expect(codes).toContain("grd/unknown-blend");
  });
});
