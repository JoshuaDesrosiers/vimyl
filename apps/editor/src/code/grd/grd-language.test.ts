import { ensureSyntaxTree, foldable } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parse, type ArtboardNode, type SceneNode, type SpriteNode } from "@griddle/lang";
import { HUD_TEXT, TEST_REGISTRY } from "../../model/test-ops";
import { completionsAt } from "./grd-complete";
import { cells, inkFor, paletteColors } from "./grd-grid-tint";
import { buildGrdTree, grd } from "./grd-language";

const names = (text: string): string[] => {
  const out: string[] = [];
  buildGrdTree(text).iterate({ enter: (n) => void out.push(n.name) });
  return out;
};

describe("the .grd syntax tree", () => {
  it("has one Decl per declaration of the file, and one Component per component block", () => {
    const tree = buildGrdTree(HUD_TEXT);
    const { file } = parse(HUD_TEXT);
    const decls: string[] = [];
    for (let n = tree.topNode.firstChild; n !== null; n = n.nextSibling) if (n.name === "Decl") decls.push(HUD_TEXT.slice(n.from, n.from + 12).split(/\s/)[0]!);
    expect(decls).toEqual(file.decls.map((d) => d.kind));
    let comps = 0;
    const count = (nodes: readonly SceneNode[]): void => {
      for (const n of nodes) {
        comps += n.components.length;
        count(n.children);
      }
    };
    for (const d of file.decls) {
      if (d.kind === "artboard") count(d.nodes);
      else if (d.kind === "prefab") {
        comps += d.components.length;
        count(d.children);
      }
    }
    expect(names(HUD_TEXT).filter((n) => n === "Component")).toHaveLength(comps);
  });

  it("types the tokens: keywords, type names, numbers, strings, colors, comments, grid rows and palette characters", () => {
    const text = 'griddle 1\n// hi\npalette p {\n  k  #000000\n}\nsprite s 2x1 palette=p {\n  kk\n}\nartboard A 8x8 {\n  text t "x" color=k\n  Foo { n: 1 }\n}\n';
    const seen = new Map<string, string[]>();
    buildGrdTree(text).iterate({ enter: (n) => void (seen.get(n.name) ?? seen.set(n.name, []).get(n.name)!).push(text.slice(n.from, n.to)) });
    expect(seen.get("Comment")).toEqual(["// hi"]);
    expect(seen.get("PaletteChar")).toEqual(["k"]);
    expect(seen.get("Color")).toEqual(["#000000"]);
    expect(seen.get("GridRow")).toEqual(["kk"]);
    expect(seen.get("String")).toEqual(['"x"']);
    expect(seen.get("Size")).toEqual(["2x1", "8x8"]);
    expect(seen.get("Component")).toEqual(["Foo { n: 1 }"]);
    expect(seen.get("Keyword")).toEqual(expect.arrayContaining(["griddle", "palette", "sprite", "artboard", "text", "color"]));
    expect(seen.get("TypeName")).toEqual(expect.arrayContaining(["A", "Foo"]));
    expect(seen.get("Error")).toBeUndefined();
  });

  it("blocks fold: a declaration's body, a component block and a sprite grid", () => {
    const state = EditorState.create({ doc: HUD_TEXT, extensions: [grd()] });
    ensureSyntaxTree(state, state.doc.length, 1000);
    // The editor normalizes line breaks, so positions are looked up in its text.
    const doc = state.doc.toString();
    const foldAt = (needle: string): { from: number; to: number } | null => {
      const at = doc.indexOf(needle);
      const line = state.doc.lineAt(at);
      return foldable(state, line.from, line.to);
    };
    expect(foldAt("palette sweetie {")).not.toBeNull();
    expect(foldAt("sprite ghost 12x12")).not.toBeNull();
    expect(foldAt("artboard Hud 96x64")).not.toBeNull();
    expect(foldAt("machine Hud_Logic {")).not.toBeNull();
    expect(foldAt("camera main {")).not.toBeNull();
    expect(foldAt("griddle 1")).toBeNull();
  });

  it("never throws, keeps every node inside the text and in order, for damaged sources (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: HUD_TEXT.length }), fc.integer({ min: 0, max: 40 }), fc.string({ maxLength: 6 }), (at, cut, ins) => {
        const text = HUD_TEXT.slice(0, at) + ins + HUD_TEXT.slice(at + cut);
        const tree = buildGrdTree(text);
        expect(tree.length).toBe(text.length);
        tree.iterate({
          enter: (n) => {
            expect(n.from).toBeGreaterThanOrEqual(0);
            expect(n.to).toBeLessThanOrEqual(text.length);
            expect(n.to).toBeGreaterThanOrEqual(n.from);
            let prev = n.from;
            for (let c = n.node.firstChild; c !== null; c = c.nextSibling) {
              expect(c.from).toBeGreaterThanOrEqual(prev);
              expect(c.to).toBeLessThanOrEqual(n.to);
              prev = c.to;
            }
          },
        });
      }),
      { numRuns: 40 },
    );
  });
});

describe("palette-tinted sprite grids", () => {
  it("every opaque character of every grid row of the ghost gets its palette color; transparent ones get none", () => {
    const tree = buildGrdTree(HUD_TEXT);
    const palettes = paletteColors(tree, HUD_TEXT);
    expect([...palettes.keys()]).toEqual(["sweetie"]);
    expect(palettes.get("sweetie")!.get("k")).toBe("#1a1c2c");
    expect(palettes.get("sweetie")!.get(".")).toBeNull();
    const all = cells(tree, HUD_TEXT, 0, HUD_TEXT.length);
    const { file } = parse(HUD_TEXT);
    let want = 0;
    for (const d of file.decls) if (d.kind === "sprite") want += (d as SpriteNode).frames.reduce((n, f) => n + f.rows.reduce((m, r) => m + [...r].filter((c) => c !== ".").length, 0), 0);
    expect(all).toHaveLength(want);
    const first = all[0]!;
    expect(HUD_TEXT.slice(first.from, first.to)).toBe("k");
    expect(first.background).toBe("#1a1c2c");
    expect(first.color).toBe("#fff");
  });

  it("only the asked range is tinted, and a sprite that names another palette uses it", () => {
    const text = 'griddle 1\npalette a {\n  x  #ff0000\n}\npalette b {\n  x  #00ff00\n}\nsprite s 2x2 palette=b {\n  xx\n  xx\n}\n';
    const tree = buildGrdTree(text);
    const all = cells(tree, text, 0, text.length);
    expect(all).toHaveLength(4);
    expect(new Set(all.map((c) => c.background))).toEqual(new Set(["#00ff00"]));
    const rows = text.indexOf("  xx\n  xx");
    expect(cells(tree, text, rows, rows + 4).length).toBeGreaterThan(0);
    expect(cells(tree, text, 0, 5)).toHaveLength(0);
  });

  it("ink is black on light colors and white on dark ones (readable)", () => {
    expect(inkFor("#f4f4f4")).toBe("#000");
    expect(inkFor("#1a1c2c")).toBe("#fff");
    expect(inkFor("rgba(255, 255, 255, 0.50)")).toBe("#000");
  });
});

describe("autocomplete", () => {
  const { file } = parse(HUD_TEXT);
  const schemas = TEST_REGISTRY;
  const at = (before: string, after = ""): ReturnType<typeof completionsAt> => completionsAt({ text: before + after, pos: before.length, file, schemas });
  const labels = (c: ReturnType<typeof completionsAt>): string[] => c?.items.map((i) => i.label) ?? [];

  it("offers the declaration keywords at the top level", () => {
    const c = at("griddle 1\n\nart");
    expect(labels(c)).toEqual(expect.arrayContaining(["artboard", "palette", "sprite", "machine"]));
    expect(c!.from).toBe("griddle 1\n\n".length);
  });

  it("offers node keywords and component types at the start of an item in an artboard", () => {
    const src = "griddle 1\nartboard A 8x8 {\n  ";
    expect(labels(at(src))).toEqual(expect.arrayContaining(["rect", "sprite", "text", "RigidBody", "HitFlash"]));
    const typed = at(`${src}Rig`);
    expect(labels(typed)).toContain("RigidBody");
    expect(labels(typed)).not.toContain("rect");
    expect(typed!.items.find((i) => i.label === "RigidBody")!.apply).toBe("RigidBody { }");
  });

  it("offers the fields of the component block the cursor is in, and not the ones already written", () => {
    const src = "griddle 1\nartboard A 8x8 {\n  group g {\n    BoxCollider { width: 4  ";
    const c = at(src);
    expect(labels(c)).toEqual(expect.arrayContaining(["height", "friction", "sensor"]));
    expect(labels(c)).not.toContain("width");
    expect(c!.items.find((i) => i.label === "height")!.apply).toBe("height: 8");
  });

  it("offers a field's values: enum options and booleans", () => {
    const src = "griddle 1\nartboard A 8x8 {\n  group g {\n    RigidBody { body: ";
    expect(labels(at(src))).toEqual(expect.arrayContaining(["fixed", "dynamic", "kinematic"]));
    expect(labels(at("griddle 1\nartboard A 8x8 {\n  group g {\n    BoxCollider { sensor: "))).toEqual(["true", "false"]);
  });

  it("offers view model paths after bind, when and on", () => {
    const src = "griddle 1\nartboard A 8x8 {\n  progress p: fill bind Pl";
    expect(labels(at(src))).toEqual(expect.arrayContaining(["Player.hp", "Player.name", "Player.isHurt"]));
    expect(labels(at("machine M {\n  idle -> low when Player.h"))).toContain("Player.hp");
  });

  it("offers palette characters after fill= and color=, sprite names after a colon, fonts after font=", () => {
    const art = "artboard A 8x8 {\n";
    expect(labels(at(`${art}  rect r at 0,0 size 1x1 fill=`))).toEqual(expect.arrayContaining(["k", "w", "g"]));
    expect(labels(at(`${art}  progress p: `))).toEqual(expect.arrayContaining(["fill", "ghost"]));
    expect(labels(at(`${art}  text t font=`))).toContain("mite");
  });

  it("offers timeline names after play, states after initial and ->, and node.prop in a timeline", () => {
    expect(labels(at("machine M {\n  initial idle\n  state idle { play "))).toEqual(expect.arrayContaining(["idle_float", "hurt_flash"]));
    expect(labels(at("machine M {\n  state a { }\n  state b { }\n  initial "))).toEqual(["a", "b"]);
    expect(labels(at("machine M {\n  state a { }\n  state b { }\n  a -> "))).toEqual(["a", "b"]);
    const tl = at("timeline t 4f fps=8 {\n  ghost.");
    expect(labels(tl)).toEqual(expect.arrayContaining(["x", "y", "frame", "sprite"]));
    expect(labels(at("timeline t 4f fps=8 {\n  gh"))).toContain("ghost");
  });

  it("offers nothing in comments, grids, palette bodies and plain strings", () => {
    expect(at("griddle 1\n// art")).toBeNull();
    expect(at("griddle 1\nsprite s 2x2 {\n  ka")).toBeNull();
    expect(at("griddle 1\npalette p {\n  k")).toBeNull();
    expect(at('griddle 1\nartboard A 8x8 {\n  text t "he')).toBeNull();
  });
});
