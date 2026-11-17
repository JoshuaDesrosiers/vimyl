/**
 * Zoom gestures of the stage that the browser would otherwise take for itself: a trackpad pinch (it arrives as `ctrl` + wheel),
 * Safari's `gesture*` events, and a two-finger touch pinch and drag (Pointer Events).
 *
 * The stage owns these gestures *on the stage only*: the wheel listener is not passive so it can call `preventDefault()`
 * (otherwise the browser zooms the whole page as well), and nothing outside the stage is touched, so `Ctrl +`/`Ctrl -` and
 * the browser zoom everywhere else keep working (WCAG 1.4.4).
 *
 * Zoom is always a whole number (`pixel-rendering.md`), so a pinch moves in integer steps around the pinch center and a
 * two-finger drag pans in whole device pixels.
 */
import { whenIdle, loadable } from "../theme/loadable";
import type { View } from "./viewport";

/** What the gestures change. `StageModel` implements it. */
export interface GestureTarget {
  /** The current view. */
  readonly view: { peek(): View };
  /** Sets zoom and pan together (one change, so nothing is drawn between them). */
  setView(zoom: number, panX: number, panY: number): void;
}

/** A point in CSS pixels of the stage. */
export interface Point {
  x: number;
  y: number;
}

/** Pixels of `deltaY` that make one zoom step when the wheel sends small deltas (a trackpad pinch sends dozens of events). */
export const WHEEL_STEP_PX = 40;

/**
 * Turns `ctrl` + wheel into whole zoom steps. A wheel notch (a delta of one step or more) is one step at once; the small deltas
 * of a trackpad pinch add up until they make a step, so a pinch is not a dozen steps a second.
 *
 * @example
 * const dir = new WheelSteps().add(-120, 0); // 1: zoom in
 */
export class WheelSteps {
  #acc = 0;

  /** Adds a wheel event; returns the zoom step it makes: `1`, `-1` or `0`. `deltaMode` 1 is lines, 2 is pages. */
  add(deltaY: number, deltaMode: number): 1 | -1 | 0 {
    if (deltaY === 0 || !Number.isFinite(deltaY)) return 0;
    const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
    if (Math.abs(px) >= WHEEL_STEP_PX) {
      this.#acc = 0;
      return px < 0 ? 1 : -1;
    }
    if (this.#acc !== 0 && Math.sign(this.#acc) !== Math.sign(px)) this.#acc = 0;
    this.#acc += px;
    if (Math.abs(this.#acc) >= WHEEL_STEP_PX) {
      const dir = this.#acc < 0 ? 1 : -1;
      this.#acc = 0;
      return dir;
    }
    return 0;
  }
}

/** What the stage hands the DOM wiring. */
export interface StageGestureHost {
  /** The stage's zoom and pan. */
  readonly target: GestureTarget;
  /** Zooms by one step around a CSS point of the stage (a wheel step). */
  zoomStep(dir: 1 | -1, at: Point): void;
  /** Ends whatever the first finger started (a drag, a stroke). */
  endGesture(): void;
}

/** The touch and gesture half (`pinch-touch.ts`): a chunk of its own. */
export const touchChunk = loadable(() => import("./pinch-touch"));

/**
 * Wires the stage element. The wheel listener is registered with `{ passive: false }` and calls `preventDefault()` for every
 * `ctrl`/`meta` wheel (a trackpad pinch is a `ctrl` + wheel), even when the zoom is already at its limit, so the browser never
 * zooms the page from the stage. Safari's gesture events are cancelled at once and, when the touch chunk is there, zoom the stage.
 * Two-finger touch pinch and pan come from the touch chunk, which loads when the browser is idle and at the latest at the first
 * touch (the touches that came before it loaded are replayed). Returns a function that removes every listener.
 *
 * @example
 * useEffect(() => attachStageGestures(el, host), [el, host]);
 */
export function attachStageGestures(el: HTMLElement, host: StageGestureHost): () => void {
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const steps = new WheelSteps();
  let touch: { detach(): void; replayDown(e: PointerEvent): void } | null = null;
  let disposed = false;
  let loading = false;
  const early: PointerEvent[] = [];

  const onWheel = (e: WheelEvent): void => {
    if (!e.ctrlKey && !e.metaKey) return;
    // Ctrl + wheel is zoom, here and only here: stop the browser from zooming the page too.
    e.preventDefault();
    const dir = steps.add(e.deltaY, e.deltaMode);
    if (dir !== 0) host.zoomStep(dir, local(e));
  };
  const load = (): void => {
    if (loading) return;
    loading = true;
    void touchChunk.load().then((m) => {
      if (disposed) return;
      touch = m.attachTouchGestures(el, host);
      for (const e of early.splice(0)) touch.replayDown(e);
    });
  };
  // Until the touch chunk is attached, a touch is remembered and the chunk is asked for.
  const onEarlyDown = (e: PointerEvent): void => {
    if (e.pointerType !== "touch" || touch !== null) return;
    early.push(e);
    load();
  };
  // Safari's gestures have to be cancelled in the event itself.
  const cancel = (e: Event): void => {
    e.preventDefault();
    load();
  };
  const stopIdle = whenIdle(load);

  el.addEventListener("wheel", onWheel, { passive: false });
  el.addEventListener("pointerdown", onEarlyDown);
  el.addEventListener("gesturestart", cancel);
  el.addEventListener("gesturechange", cancel);
  el.addEventListener("gestureend", cancel);
  return () => {
    disposed = true;
    stopIdle();
    touch?.detach();
    el.removeEventListener("wheel", onWheel);
    el.removeEventListener("pointerdown", onEarlyDown);
    el.removeEventListener("gesturestart", cancel);
    el.removeEventListener("gesturechange", cancel);
    el.removeEventListener("gestureend", cancel);
  };
}