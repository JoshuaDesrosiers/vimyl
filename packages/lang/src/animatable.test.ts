import { describe, expect, it } from "vitest";
import { NODE_TYPES, animatableProps, createRegistry, BUILTIN_SCHEMAS, parse, validate, type PropKind } from "./index";

const SAMPLE: Record<PropKind, string> = { number: "1", visible: "1", str: '"hi"', char: "k", sprite: "dot", align: "left" };

describe("animatableProps", () => {
  it("every node type can animate x, y and visible, plus the properties of its form", () => {
    for (const t of NODE_TYPES) {
      const names = animatableProps(t).map((p) => p.prop);
      expect(names.slice(0, 3)).toEqual(["x", "y", "visible"]);
    }
    expect(animatableProps("sprite").map((p) => p.prop)).toEqual(["x", "y", "visible", "opacity", "frame", "sprite"]);
    expect(animatableProps("text").map((p) => `${p.prop}:${p.kind}`)).toEqual(["x:number", "y:number", "visible:visible", "opacity:number", "text:str", "color:char", "align:align"]);
    expect(animatableProps("camera").map((p) => p.prop)).toEqual(["x", "y", "visible", "opacity"]);
  });

  it("offers only tracks the validator accepts: a timeline with one key of the right kind on each is valid", () => {
    const nodes: Record<string, string> = {
      rect: "rect r at 0,0 size 4x4 fill=k",
      sprite: "sprite dot at 0,0",
      nineslice: "nineslice n: panel at 0,0 size 8x8",
      text: 'text t at 0,0 "x"',
      progress: "progress p: panel bind 1",
      group: "group g",
    };
    for (const [type, line] of Object.entries(nodes)) {
      const id = line.split(" ")[1]!.replace(":", "");
      const tracks = animatableProps(type as never).map((p) => `  ${id}.${p.prop}  0:${SAMPLE[p.kind]}`).join("\n");
      const src = `griddle 1\npalette p {\n  . transparent\n  k #000000\n}\nsprite dot 2x2 palette=p {\n  kk\n  kk\n}\nsprite panel 4x4 palette=p {\n  kkkk\n  kkkk\n  kkkk\n  kkkk\n}\nnineslice panel { top 1 right 1 bottom 1 left 1 fill stretch }\nviewmodel V {\n  x: number = 1\n}\nartboard A 32x32 {\n  ${line}\n}\ntimeline t1 4f fps=4 {\n${tracks}\n}\n`;
      const { file, diagnostics } = parse(src);
      const problems = [...diagnostics, ...validate(file, createRegistry(BUILTIN_SCHEMAS))].filter((d) => d.severity === "error" && d.code.startsWith("grd/timeline"));
      expect(problems, `${type}: ${problems.map((p) => p.message).join("; ")}`).toEqual([]);
    }
  });

  it("returns a fresh list each time, so callers cannot change the table", () => {
    const a = animatableProps("rect");
    a.pop();
    expect(animatableProps("rect")).toHaveLength(7);
  });
});