/**
 * The platform the player runs on, in one small interface.
 *
 * Everything the player needs from the page is listed here, feature-detected, and replaceable: an embedder that runs the
 * player in a worker-backed shell or a native webview, or a test with fakes, passes a partial {@link PlayerHost} in the
 * `host` option and the rest comes from {@link browserHost}. No user-agent sniffing anywhere.
 */
import { defaultLoopHost, defaultVisibilityHost, type EventTargetLike, type LoopHost, type VisibilityHost } from "@griddle/core";
import { createBackend, type Backend, type BackendChoice } from "@griddle/render";

/** Callbacks the player hands to a new backend. */
export interface BackendHooks {
  onContextLost: () => void;
  onContextRestored: () => void;
}

/** What the player needs from its platform. */
export interface PlayerHost {
  /** Frame scheduling and the clock (`requestAnimationFrame`, or a timer where there is none). */
  loop: LoopHost;
  /** Page visibility; `null` where there is no document. The loop stops while hidden. */
  visibility: VisibilityHost | null;
  /** Device pixels per CSS pixel, fractional values included. Read again on every resize. */
  devicePixelRatio(): number;
  /** Makes the output canvas when `mount` is given a container. */
  createCanvas(container: HTMLElement): HTMLCanvasElement;
  /** Makes the backend. The default is `createBackend` of `@griddle/render`. */
  createBackend(canvas: HTMLCanvasElement, choice: BackendChoice, hooks: BackendHooks): Backend;
  /** Calls `cb` when the element's box changes or the page zoom/DPR changes. Returns the function that stops it. */
  observeResize(el: Element, cb: () => void): () => void;
  /** Where keyboard events are listened for: the canvas by default (it is focusable), `null` for none. */
  inputTarget(canvas: HTMLCanvasElement): EventTargetLike | null;
  /** Timers, for the context-loss grace period. */
  setTimeout(cb: () => void, ms: number): number;
  clearTimeout(handle: number): void;
}

/** The size of the box the artboard may use, in CSS px (`0` when the element has no layout yet). */
export function boxOf(el: Element): { w: number; h: number } {
  const e = el as HTMLElement;
  // The measured box has fractions (the client size is rounded to whole CSS px, which at 150% zoom is up to a device pixel off).
  const r = typeof e.getBoundingClientRect === "function" ? e.getBoundingClientRect() : null;
  return { w: r !== null && r.width > 0 ? r.width : e.clientWidth || 0, h: r !== null && r.height > 0 ? r.height : e.clientHeight || 0 };
}

/**
 * Keyboard and pointer events come from the canvas (it takes focus, so a page full of widgets does not share its keys), and
 * gamepad connection events from the window, which is the only place the browser fires them.
 *
 * @example
 * scene.input.attach(splitTarget(canvas, window));
 */
export function splitTarget(canvas: EventTargetLike, win: Partial<EventTargetLike>): EventTargetLike {
  const pick = (type: string): Partial<EventTargetLike> | EventTargetLike => (type.startsWith("gamepad") && win.addEventListener !== undefined ? win : canvas);
  return {
    addEventListener: (type, l) => pick(type).addEventListener?.(type, l),
    removeEventListener: (type, l) => pick(type).removeEventListener?.(type, l),
  };
}

/**
 * The host of a real page.
 *
 * @example
 * const host = { ...browserHost(), devicePixelRatio: () => 2 };
 */
export function browserHost(): PlayerHost {
  const g = globalThis as {
    devicePixelRatio?: number;
    ResizeObserver?: typeof ResizeObserver;
    addEventListener?: (type: string, cb: () => void) => void;
    removeEventListener?: (type: string, cb: () => void) => void;
    setTimeout: (cb: () => void, ms: number) => number;
    clearTimeout: (h: number) => void;
  };
  return {
    loop: defaultLoopHost(),
    visibility: defaultVisibilityHost(),
    devicePixelRatio: () => (typeof g.devicePixelRatio === "number" && g.devicePixelRatio > 0 ? g.devicePixelRatio : 1),
    createCanvas(container) {
      return container.ownerDocument.createElement("canvas");
    },
    createBackend: (canvas, choice, hooks) => createBackend(canvas, { backend: choice, ...hooks }),
    observeResize(el, cb) {
      const stops: (() => void)[] = [];
      // The box changes (container resized) ...
      if (typeof g.ResizeObserver === "function") {
        const ro = new g.ResizeObserver(() => cb());
        ro.observe(el);
        stops.push(() => ro.disconnect());
      }
      // ... or the page zoom or the screen changes (window resize fires for both, and is the fallback without ResizeObserver).
      if (g.addEventListener !== undefined && g.removeEventListener !== undefined) {
        g.addEventListener("resize", cb);
        stops.push(() => g.removeEventListener?.("resize", cb));
      }
      return () => {
        for (const s of stops) s();
      };
    },
    inputTarget: (canvas) => splitTarget(canvas as unknown as EventTargetLike, globalThis as unknown as Partial<EventTargetLike>),
    setTimeout: (cb, ms) => g.setTimeout(cb, ms),
    clearTimeout: (h) => g.clearTimeout(h),
  };
}
