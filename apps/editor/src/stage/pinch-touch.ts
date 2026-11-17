/**
 * The touch half of the stage's gestures: a two-finger pinch and drag (Pointer Events) and Safari's trackpad pinch (gesture*
 * events). It is a chunk of its own, loaded when the browser is idle after the first frame and at the latest by the first touch
 * (pinch.ts keeps the touch events that arrive meanwhile and replays them), because mouse and keyboard users never need it.
 */
import { clampZoom, panBy, zoomAround, type View } from "./viewport";
import type { GestureTarget, Point, StageGestureHost } from "./pinch";

/**
 * Tracks the touches on the stage. With two touches down it turns their distance into a whole zoom around where the pinch
 * started and their movement into a pan. A third finger is ignored. When one finger lifts the pinch ends, and the finger
 * that is left stays quiet until every finger is up (so the end of a pinch never starts a drag).
 *
 * @example
 * const pinch = new PinchTracker(model, () => stage.pointerUp());
 * if (pinch.down(e.pointerId, local(e))) ...
 */
export class PinchTracker {
  readonly #touches = new Map<number, Point>();
  #ids: [number, number] | null = null;
  #quiet = false;
  #start = { dist: 1, cx: 0, cy: 0, view: { zoom: 1, panX: 0, panY: 0, dpr: 1 } as View };

  /**
   * @param target the view to change.
   * @param onStart called when the second finger lands, before the first pinch update: the stage ends the drag the first finger started.
   */
  constructor(
    private readonly target: GestureTarget,
    private readonly onStart: () => void,
  ) {}

  /** True while two fingers are pinching. */
  get active(): boolean {
    return this.#ids !== null;
  }

  /** True while the stage must ignore touch pointers: a pinch is running, or one has just ended and a finger is still down. */
  get owning(): boolean {
    return this.#ids !== null || this.#quiet;
  }

  /** A touch landed. Returns true when the gesture layer owns it (the stage must not see it). */
  down(id: number, p: Point): boolean {
    this.#touches.set(id, p);
    if (this.#ids === null && !this.#quiet && this.#touches.size === 2) {
      const [a, b] = [...this.#touches.keys()] as [number, number];
      this.#ids = [a, b];
      this.onStart();
      const pa = this.#touches.get(a)!;
      const pb = this.#touches.get(b)!;
      this.#start = { dist: Math.max(1, Math.hypot(pb.x - pa.x, pb.y - pa.y)), cx: (pa.x + pb.x) / 2, cy: (pa.y + pb.y) / 2, view: { ...this.target.view.peek() } };
      return true;
    }
    return this.owning;
  }

  /** A touch moved. Returns true when the gesture layer owns it. */
  move(id: number, p: Point): boolean {
    if (!this.#touches.has(id)) return false;
    this.#touches.set(id, p);
    const ids = this.#ids;
    if (ids === null) return this.#quiet;
    if (id !== ids[0] && id !== ids[1]) return true;
    const pa = this.#touches.get(ids[0])!;
    const pb = this.#touches.get(ids[1])!;
    const s = this.#start;
    const dist = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const zoom = clampZoom(s.view.zoom * (dist / s.dist));
    const cx = (pa.x + pb.x) / 2;
    const cy = (pa.y + pb.y) / 2;
    // Zoom around where the pinch began, then follow the fingers' center: the pinch zooms, the drag pans.
    const v = panBy(zoomAround(s.view, zoom, s.cx, s.cy), cx - s.cx, cy - s.cy);
    this.target.setView(v.zoom, v.panX, v.panY);
    return true;
  }

  /** A touch ended or was cancelled. Returns true when the gesture layer owned it. */
  up(id: number): boolean {
    const had = this.#touches.delete(id);
    const owned = this.owning && had;
    if (this.#ids !== null && (id === this.#ids[0] || id === this.#ids[1])) {
      this.#ids = null;
      this.#quiet = this.#touches.size > 0;
    }
    if (this.#touches.size === 0) this.#quiet = false;
    return owned;
  }
}

/**
 * Safari's trackpad pinch (`gesturestart`, `gesturechange`, `gestureend`): the browser would zoom the page, so the stage cancels
 * the event and zooms itself by `scale`, in whole steps around where the gesture started.
 */
export class GestureZoom {
  #base: View | null = null;
  #x = 0;
  #y = 0;

  constructor(private readonly target: GestureTarget) {}

  start(at: Point): void {
    this.#base = { ...this.target.view.peek() };
    this.#x = at.x;
    this.#y = at.y;
  }

  change(scale: number): void {
    const base = this.#base;
    if (base === null || !(scale > 0)) return;
    const v = zoomAround(base, clampZoom(base.zoom * scale), this.#x, this.#y);
    this.target.setView(v.zoom, v.panX, v.panY);
  }

  end(): void {
    this.#base = null;
  }
}


interface SafariGestureEvent extends Event {
  scale: number;
  clientX: number;
  clientY: number;
}

/** What {@link attachTouchGestures} gives back. */
export interface TouchHandle {
  detach(): void;
  /** A touch pointerdown that arrived before this module was loaded. */
  replayDown(e: PointerEvent): void;
}

/**
 * Wires the touch pointers and Safari's gesture events of the stage element. While a two-finger pinch runs, its pointer events do
 * not reach the stage's own handlers (stopPropagation).
 */
export function attachTouchGestures(el: HTMLElement, host: StageGestureHost): TouchHandle {
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinch = new PinchTracker(host.target, () => host.endGesture());
  const gesture = new GestureZoom(host.target);
  const onTouch = (kind: "down" | "move" | "up") => (e: PointerEvent): void => {
    if (e.pointerType !== "touch") return;
    const owned = kind === "down" ? pinch.down(e.pointerId, local(e)) : kind === "move" ? pinch.move(e.pointerId, local(e)) : pinch.up(e.pointerId);
    if (owned) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const down = onTouch("down");
  const move = onTouch("move");
  const up = onTouch("up");
  const gStart = (e: Event): void => gesture.start(local(e as SafariGestureEvent));
  const gChange = (e: Event): void => gesture.change((e as SafariGestureEvent).scale);
  const gEnd = (): void => gesture.end();
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("gesturestart", gStart);
  el.addEventListener("gesturechange", gChange);
  el.addEventListener("gestureend", gEnd);
  return {
    replayDown: down,
    detach() {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("gesturestart", gStart);
      el.removeEventListener("gesturechange", gChange);
      el.removeEventListener("gestureend", gEnd);
    },
  };
}
