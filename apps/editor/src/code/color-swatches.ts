import { RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";

/** A swatch was clicked: the owner opens a color picker and writes the new hex over `from..to`. */
export interface ColorPickRequest {
  from: number;
  to: number;
  hex: string;
  x: number;
  y: number;
}

/** The DOM event the swatches send on the editor's root (`view.dom`). */
export const COLOR_PICK_EVENT = "griddle-color-pick";

const HEX = /#[0-9a-fA-F]{6}(?![0-9a-fA-F])/g;

class SwatchWidget extends WidgetType {
  constructor(
    readonly hex: string,
    readonly from: number,
  ) {
    super();
  }
  eq(other: SwatchWidget): boolean {
    return other.hex === this.hex && other.from === this.from;
  }
  toDOM(view: EditorView): HTMLElement {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cm-color-swatch";
    b.style.background = this.hex;
    b.setAttribute("aria-label", `Edit color ${this.hex}`);
    b.title = `${this.hex}: click to pick a color`;
    const open = (x: number, y: number) =>
      view.dom.dispatchEvent(new CustomEvent<ColorPickRequest>(COLOR_PICK_EVENT, { bubbles: true, detail: { from: this.from, to: this.from + 7, hex: this.hex.toLowerCase(), x, y } }));
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      e.preventDefault();
      const r = b.getBoundingClientRect();
      open(r.left, r.bottom + 2);
    });
    return b;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

function build(view: EditorView): DecorationSet {
  const out = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.doc.sliceString(from, to);
    HEX.lastIndex = 0;
    for (let m = HEX.exec(text); m !== null; m = HEX.exec(text)) {
      const at = from + m.index;
      out.add(at, at, Decoration.widget({ widget: new SwatchWidget(m[0], at), side: -1 }));
    }
  }
  return out.finish();
}

/**
 * Puts a small clickable swatch before every `#rrggbb` color in the document (palette entries, `fill=` colors...).
 * Clicking one fires {@link COLOR_PICK_EVENT} on the editor so the owner can open its color picker; the owner then
 * replaces the 7 characters of the hex, which is one ordinary, undoable edit.
 */
export function colorSwatches(): Extension {
  return [
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = build(view);
        }
        update(u: ViewUpdate) {
          if (u.docChanged || u.viewportChanged) this.decorations = build(u.view);
        }
      },
      { decorations: (v) => v.decorations },
    ),
    EditorView.baseTheme({
      ".cm-color-swatch": { display: "inline-block", width: "11px", height: "11px", margin: "0 5px 0 0", padding: "0", border: "1px solid #fff", verticalAlign: "-1px", cursor: "pointer" },
      ".cm-color-swatch:focus-visible": { outline: "1px dashed #fff", outlineOffset: "2px" },
    }),
  ];
}
