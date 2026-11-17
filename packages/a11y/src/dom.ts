/**
 * The small slice of the DOM that `@griddle/a11y` touches.
 *
 * Everything that needs a document goes through these interfaces, so the logic (what the mirror creates, when it writes,
 * what it announces) is tested in Node with a fake DOM (`test-support.ts`), and the real browser DOM is plugged in by
 * {@link browserDocument}. Only `browserDocument` and `browserWindow` know about the real thing.
 */

/** The inline styles the mirror sets. A `CSSStyleDeclaration` has all of them. */
export interface StyleLike {
  position: string;
  left: string;
  top: string;
  width: string;
  height: string;
  margin: string;
  padding: string;
  border: string;
  background: string;
  opacity: string;
  overflow: string;
  pointerEvents: string;
  font: string;
  color: string;
  imageRendering: string;
}

/** What an event handler reads. DOM events satisfy it. */
export interface EventLike {
  readonly type: string;
  readonly code?: string;
  readonly key?: string;
  readonly button?: number;
  readonly detail?: number;
  readonly repeat?: boolean;
  preventDefault?(): void;
}

/** An element, as far as the mirror needs one. */
export interface ElementLike {
  readonly style: StyleLike;
  id: string;
  className: string;
  hidden: boolean;
  tabIndex: number;
  textContent: string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  append(...children: ElementLike[]): void;
  remove(): void;
  focus(options?: { preventScroll?: boolean }): void;
  /** `Element.matches`. Optional so a fake or an old host can leave it out. */
  matches?(selector: string): boolean;
  addEventListener(type: string, listener: (event: EventLike) => void): void;
  removeEventListener(type: string, listener: (event: EventLike) => void): void;
}

/** The output canvas: an element with a backing store and a position in its parent. */
export interface CanvasLike extends ElementLike {
  width: number;
  height: number;
  readonly offsetLeft: number;
  readonly offsetTop: number;
  readonly parentElement: ElementLike | null;
}

/** Creates elements. `document` satisfies it (through {@link browserDocument}). */
export interface DocumentLike {
  createElement(tag: string): ElementLike;
}

/** Something that has events and a "hidden" state: `document`. */
export interface VisibilityTarget {
  readonly hidden: boolean;
  addEventListener(type: string, listener: (event: EventLike) => void): void;
  removeEventListener(type: string, listener: (event: EventLike) => void): void;
}

/** Event targets of the page: `window` and `document`, or `null` outside a browser. */
export interface PageLike {
  readonly window: Pick<VisibilityTarget, "addEventListener" | "removeEventListener">;
  readonly document: VisibilityTarget;
}

/**
 * The real `document`, or `null` where there is none (workers, Node). The one unchecked cast of the package: the DOM's
 * element types are wider than the slice above (overloaded `addEventListener`, `append` taking strings), so they do not
 * assign structurally, but every member used here exists on a real element with the same meaning.
 *
 * @example
 * const doc = browserDocument();
 * if (doc !== null) attachA11y({ ..., document: doc });
 */
export function browserDocument(): DocumentLike | null {
  const g = globalThis as { document?: unknown };
  return typeof g.document === "object" && g.document !== null ? (g.document as DocumentLike) : null;
}

/**
 * A real canvas as a {@link CanvasLike} (the same cast as {@link browserDocument}, for the same reason).
 *
 * @example
 * attachA11y({ canvas: browserCanvas(canvas), ... });
 */
export function browserCanvas(canvas: HTMLCanvasElement): CanvasLike {
  return canvas as unknown as CanvasLike;
}

/**
 * The page's `window` and `document` as event targets, or `null` outside a browser.
 *
 * @example
 * const page = browserPage();
 */
export function browserPage(): PageLike | null {
  const g = globalThis as { window?: unknown; document?: unknown };
  if (typeof g.window !== "object" || g.window === null || typeof g.document !== "object" || g.document === null) return null;
  return { window: g.window as PageLike["window"], document: g.document as VisibilityTarget };
}

/** Styles every mirror element starts with: invisible (not `display: none`, so magnifiers and touch exploration see it), no chrome. */
export function applyMirrorStyle(style: StyleLike, interactive: boolean): void {
  style.position = "absolute";
  style.margin = "0";
  style.padding = "0";
  style.border = "0";
  style.background = "transparent";
  style.opacity = "0";
  style.overflow = "hidden";
  style.font = "inherit";
  style.color = "inherit";
  style.pointerEvents = interactive ? "auto" : "none";
}
