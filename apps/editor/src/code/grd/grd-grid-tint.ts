/**
 * Palette-tinted sprite grids: every character of a grid row gets the color its palette gives it, so a sprite can be read in the
 * source like a picture. The palettes come from the syntax tree (`palette name { k #1a1c2c ... }`), the palette of a sprite from
 * its `palette=name` (else the first one), and only the rows in view are decorated.
 */
import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";
import type { SyntaxNode, Tree } from "@lezer/common";

/** A palette: its characters and their CSS colors (`null` for transparent). */
export type PaletteColors = ReadonlyMap<string, string | null>;

/**
 * Reads the palettes of a file from its tree.
 *
 * @example
 * paletteColors(tree, source).get("sweetie")!.get("k"); // "#1a1c2c"
 */
export function paletteColors(tree: Tree, source: string): Map<string, PaletteColors> {
  const out = new Map<string, PaletteColors>();
  for (let d = tree.topNode.firstChild; d !== null; d = d.nextSibling) {
    if (d.name !== "Decl" || word(d.firstChild, source) !== "palette") continue;
    let name = "";
    const colors = new Map<string, string | null>();
    for (let n = d.firstChild?.nextSibling ?? null; n !== null; n = n.nextSibling) {
      if (name === "" && (n.name === "Word" || n.name === "TypeName")) name = source.slice(n.from, n.to);
      if (n.name !== "PaletteBlock") continue;
      for (let e = n.firstChild; e !== null; e = e.nextSibling) {
        if (e.name !== "PaletteChar") continue;
        const next = e.nextSibling;
        const ch = source.slice(e.from, e.to);
        if (next === null) continue;
        if (next.name === "Color") colors.set(ch, css(source.slice(next.from, next.to)));
        else if (word(next, source) === "transparent") colors.set(ch, null);
      }
    }
    if (name !== "") out.set(name, colors);
  }
  return out;
}

function word(n: SyntaxNode | null, source: string): string {
  return n === null ? "" : source.slice(n.from, n.to);
}

/** `#rrggbbaa` is not CSS in older engines; keep the alpha as `rgba`. */
function css(hex: string): string | null {
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  const m = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})$/.exec(hex);
  if (m === null) return null;
  const a = parseInt(m[2]!, 16);
  if (a === 0) return null;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${(a / 255).toFixed(2)})`;
}

/** Black or white, whichever reads better on the color (by relative luminance). */
export function inkFor(color: string): "#000" | "#fff" {
  const m = /^#([0-9a-fA-F]{6})$/.exec(color) ?? /^rgba\((\d+), (\d+), (\d+)/.exec(color);
  if (m === null) return "#fff";
  const [r, g, b] = m.length === 2 ? [parseInt(m[1]!.slice(0, 2), 16), parseInt(m[1]!.slice(2, 4), 16), parseInt(m[1]!.slice(4, 6), 16)] : [Number(m[1]), Number(m[2]), Number(m[3])];
  const lin = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
  return l > 0.179 ? "#000" : "#fff";
}

/** One tinted cell of a grid row. */
export interface Cell {
  from: number;
  to: number;
  background: string;
  color: string;
}

/**
 * The cells to tint in `[from, to)`: the characters of every grid row whose palette gives them a color.
 *
 * @example
 * cells(tree, source, 0, source.length); // [{ from: 120, to: 121, background: "#1a1c2c", color: "#fff" }, ...]
 */
export function cells(tree: Tree, source: string, from: number, to: number): Cell[] {
  const palettes = paletteColors(tree, source);
  const first = palettes.values().next().value as PaletteColors | undefined;
  const out: Cell[] = [];
  tree.iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== "Decl") return;
      const kind = word(node.node.firstChild, source);
      if (kind !== "sprite") return false;
      let colors = first;
      for (let n = node.node.firstChild; n !== null; n = n.nextSibling) {
        if (word(n, source) === "palette" && n.nextSibling !== null && n.nextSibling.nextSibling !== null) {
          colors = palettes.get(word(n.nextSibling.nextSibling, source));
          break;
        }
      }
      if (colors === undefined) return false;
      for (let b = node.node.firstChild; b !== null; b = b.nextSibling) {
        if (b.name !== "GridBlock") continue;
        for (let r = b.firstChild; r !== null; r = r.nextSibling) {
          if (r.name !== "GridRow" || r.to < from || r.from > to) continue;
          for (let i = r.from; i < r.to; i++) {
            const c = colors.get(source.charAt(i));
            if (c === undefined || c === null) continue;
            out.push({ from: i, to: i + 1, background: c, color: inkFor(c) });
          }
        }
      }
      return false;
    },
  });
  return out;
}

function build(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const tree = syntaxTree(view.state);
  const source = view.state.doc.toString();
  let last = -1;
  for (const r of view.visibleRanges) {
    for (const c of cells(tree, source, r.from, r.to)) {
      if (c.from < last) continue;
      builder.add(c.from, c.to, Decoration.mark({ class: "cm-grd-cell", attributes: { style: `background:${c.background};color:${c.color}` } }));
      last = c.to;
    }
  }
  return builder.finish();
}

/** The extension: tint the grid rows in view. */
export function gridTint(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(u: ViewUpdate): void {
        if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = build(u.view);
      }
    },
    { decorations: (v) => v.decorations },
  );
}
