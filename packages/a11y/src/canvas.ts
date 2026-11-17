/**
 * What the output canvas is to assistive technology.
 *
 * A canvas is a bitmap with no meaning of its own. `CanvasSemantics` gives it `role="img"` and an `aria-label` (the
 * artboard's `label`) when the scene only shows things, and `role="application"` (focusable, so the keys reach the game) when
 * the scene takes input. Optional help text (the controls) is a hidden element that `aria-describedby` points at. The
 * render backends never touch these attributes (render-backends R5.3); this is the only place that sets them.
 */
import type { Scene } from "@griddle/core";
import type { ArtboardNode, FileNode } from "@griddle/lang";
import { isInteractive, membersOf } from "./accessible";
import { applyMirrorStyle, type DocumentLike, type ElementLike } from "./dom";

/** The label of an artboard: its `label="..."`, or `null` when it has none. */
export function artboardLabel(file: FileNode, artboard?: string): string | null {
  const boards = file.decls.filter((d): d is ArtboardNode => d.kind === "artboard");
  const board = artboard === undefined ? boards[0] : boards.find((b) => b.name === artboard);
  return board === undefined || board.label === null || board.label === "" ? null : board.label;
}

/**
 * True when the scene has something to operate: a mirrored button, checkbox or slider, or any script component (scripts read
 * input). Scenes that only display are `img`.
 *
 * @example
 * canvas.setAttribute("role", hasInput(scene) ? "application" : "img");
 */
export function hasInput(scene: Scene): boolean {
  for (const c of membersOf(scene).list) if (c.enabled && isInteractive(c.role)) return true;
  for (const node of scene.nodes) {
    if (node === null) continue;
    for (const c of node.components) if (c.__info.schema.source !== "builtin") return true;
  }
  return false;
}

let helpIds = 0;

/**
 * Sets and keeps the canvas's role, name, focusability and description. `apply` writes only what changed.
 *
 * @example
 * const semantics = new CanvasSemantics(canvas, doc, mirror.container);
 * semantics.apply({ label: "Ghost HUD", interactive: false, helpText: "" });
 */
export class CanvasSemantics {
  #role = "";
  #label = "";
  #help = "";
  #helpEl: ElementLike | null = null;
  readonly #id = `griddle-a11y-help-${++helpIds}`;

  constructor(
    readonly canvas: ElementLike,
    readonly doc: DocumentLike,
    readonly container: ElementLike,
  ) {}

  /** The role the canvas has now. */
  get role(): string {
    return this.#role;
  }

  /**
   * Writes the role (`application` when `interactive`, else `img`), the label, and the help text.
   *
   * @example
   * semantics.apply({ label: "Heads-up display", interactive: true, helpText: "Arrow keys move. Space jumps." });
   */
  apply(o: { label: string; interactive: boolean; helpText: string }): void {
    const role = o.interactive ? "application" : "img";
    const c = this.canvas;
    if (role !== this.#role) {
      this.#role = role;
      c.setAttribute("role", role);
      if (o.interactive) c.setAttribute("tabindex", "0");
      else c.removeAttribute("tabindex");
    }
    if (o.label !== this.#label) {
      this.#label = o.label;
      c.setAttribute("aria-label", o.label);
    }
    if (o.helpText !== this.#help) {
      this.#help = o.helpText;
      if (o.helpText === "") {
        this.#helpEl?.remove();
        this.#helpEl = null;
        c.removeAttribute("aria-describedby");
      } else {
        if (this.#helpEl === null) {
          const el = this.doc.createElement("div");
          applyMirrorStyle(el.style, false);
          el.style.width = "1px";
          el.style.height = "1px";
          el.id = this.#id;
          el.className = "griddle-a11y-help";
          this.container.append(el);
          this.#helpEl = el;
          c.setAttribute("aria-describedby", this.#id);
        }
        this.#helpEl.textContent = o.helpText;
      }
    }
  }

  /** Removes what `apply` set. */
  dispose(): void {
    for (const a of ["role", "aria-label", "tabindex", "aria-describedby"]) this.canvas.removeAttribute(a);
    this.#helpEl?.remove();
    this.#helpEl = null;
    this.#role = "";
    this.#label = "";
    this.#help = "";
  }
}
