/**
 * The stage's view state: zoom, pan, the toggles, and the size of the stage. Zoom is a whole number of device pixels per
 * artboard pixel. While the view is "fitted" it follows the stage size; zooming or panning by hand ends that until Fit.
 */
import { batch, computed, signal, type ReadonlySignal } from "@preact/signals-react";
import type { VisionMode } from "../paint/vision";
import { boardCss, centerPan, clampZoom, fitZoom, panBy, stepZoom, zoomAround, zoomLabel, type View } from "./viewport";

/**
 * Zoom, pan and toggles of the stage.
 *
 * @example
 * const m = new StageModel();
 * m.setViewport(800, 500, 1);
 * m.setArtboard(96, 64);
 * m.zoom.value; // 7
 */
export class StageModel {
  readonly zoom = signal(6);
  readonly panX = signal(0);
  readonly panY = signal(0);
  readonly grid = signal(false);
  readonly colliders = signal(false);
  readonly fx = signal(true);
  /** The stage's size in CSS pixels and the device pixel ratio. */
  readonly viewport = signal({ w: 0, h: 0, dpr: 1 });
  /** The artboard size in artboard pixels. */
  readonly artboard = signal({ w: 96, h: 64 });
  /** True while the view follows Fit. */
  readonly fitted = signal(true);
  /** CSS pixels on the left of the stage that floating paint panels cover. Fit keeps the artboard out of them. */
  readonly reserve = signal(0);
  /** A color vision deficiency to preview, or `none`. An editor-only view: never saved, never exported. */
  readonly vision = signal<VisionMode>("none");

  readonly view: ReadonlySignal<View> = computed(() => ({ zoom: this.zoom.value, panX: this.panX.value, panY: this.panY.value, dpr: this.viewport.value.dpr }));
  readonly label: ReadonlySignal<string> = computed(() => zoomLabel(this.zoom.value));
  /** The board's CSS box inside the stage. */
  readonly board = computed(() => boardCss(this.view.value, this.artboard.value.w, this.artboard.value.h));

  setViewport(w: number, h: number, dpr: number): void {
    const v = this.viewport.peek();
    if (v.w === w && v.h === h && v.dpr === dpr) return;
    this.viewport.value = { w, h, dpr };
    if (this.fitted.peek()) this.fit();
    else this.keepVisible();
  }

  setArtboard(w: number, h: number): void {
    const a = this.artboard.peek();
    if (a.w === w && a.h === h) return;
    this.artboard.value = { w, h };
    if (this.fitted.peek()) this.fit();
  }

  /**
   * Sets how much of the stage's left side the floating paint panels cover (CSS pixels). A fitted view fits the rest; a view the
   * user moved is pushed right, when the board still fits, so a panel never covers the artboard.
   */
  setReserve(left: number): void {
    const r = Math.max(0, Math.round(left));
    if (r === this.reserve.peek()) return;
    this.reserve.value = r;
    if (this.fitted.peek()) this.fit();
    else this.keepClear();
  }

  private keepClear(): void {
    const { w, dpr } = this.viewport.peek();
    const r = Math.round(this.reserve.peek() * dpr);
    const bw = this.artboard.peek().w * this.zoom.peek();
    if (r > 0 && this.panX.peek() < r && r + bw <= w * dpr) this.panX.value = r;
  }

  /** Fits the artboard in the part of the stage the panels leave free, at the largest whole zoom, centered there. */
  fit(): void {
    const { w, h, dpr } = this.viewport.peek();
    const a = this.artboard.peek();
    const free = Math.max(0, w - this.reserve.peek());
    const z = fitZoom(free, h, a.w, a.h, dpr);
    const c = centerPan(free, h, a.w, a.h, z, dpr);
    batch(() => {
      this.zoom.value = z;
      this.panX.value = c.panX + Math.round(this.reserve.peek() * dpr);
      this.panY.value = c.panY;
      this.fitted.value = true;
    });
  }

  /** Steps the zoom, around the stage center or around an anchor point (CSS pixels in the stage). */
  zoomStep(dir: 1 | -1, anchor?: { x: number; y: number }): void {
    this.zoomTo(stepZoom(this.zoom.peek(), dir), anchor);
  }

  zoomTo(zoom: number, anchor?: { x: number; y: number }): void {
    const vp = this.viewport.peek();
    const next = zoomAround(this.view.peek(), clampZoom(zoom), anchor?.x ?? vp.w / 2, anchor?.y ?? vp.h / 2);
    batch(() => {
      this.zoom.value = next.zoom;
      this.panX.value = next.panX;
      this.panY.value = next.panY;
      this.fitted.value = false;
    });
  }

  /** Sets zoom and pan in one change (a pinch). The view is no longer fitted. */
  setView(zoom: number, panX: number, panY: number): void {
    batch(() => {
      this.zoom.value = clampZoom(zoom);
      this.panX.value = panX;
      this.panY.value = panY;
      this.fitted.value = false;
    });
  }

  /** Moves the view by a pointer drag in CSS pixels. */
  panByCss(dx: number, dy: number): void {
    const next = panBy(this.view.peek(), dx, dy);
    batch(() => {
      this.panX.value = next.panX;
      this.panY.value = next.panY;
      this.fitted.value = false;
    });
  }

  /** Sets the view to `v` (a drag that started from a saved view). */
  setPan(panX: number, panY: number): void {
    batch(() => {
      this.panX.value = panX;
      this.panY.value = panY;
      this.fitted.value = false;
    });
  }

  /** After the stage was resized by hand while not fitted: keep at least part of the board in view. */
  private keepVisible(): void {
    const { w, h, dpr } = this.viewport.peek();
    const a = this.artboard.peek();
    const z = this.zoom.peek();
    const bw = a.w * z;
    const bh = a.h * z;
    const x = Math.min(Math.max(this.panX.peek(), -bw + 32 * dpr), w * dpr - 32 * dpr);
    const y = Math.min(Math.max(this.panY.peek(), -bh + 32 * dpr), h * dpr - 32 * dpr);
    if (x !== this.panX.peek()) this.panX.value = x;
    if (y !== this.panY.peek()) this.panY.value = y;
  }
}
