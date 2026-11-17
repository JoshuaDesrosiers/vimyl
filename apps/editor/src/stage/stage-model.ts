/**
 * The stage's view state: zoom, pan, the toggles, and the size of the stage. Zoom is a whole number of device pixels per
 * artboard pixel. While the view is "fitted" it follows the stage size; zooming or panning by hand ends that until Fit.
 */
import { batch, computed, signal, type ReadonlySignal } from "@preact/signals-react";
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
  readonly grid = signal(true);
  readonly colliders = signal(false);
  readonly fx = signal(true);
  /** The stage's size in CSS pixels and the device pixel ratio. */
  readonly viewport = signal({ w: 0, h: 0, dpr: 1 });
  /** The artboard size in artboard pixels. */
  readonly artboard = signal({ w: 96, h: 64 });
  /** True while the view follows Fit. */
  readonly fitted = signal(true);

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

  /** Fits the artboard in the stage at the largest whole zoom, centered. */
  fit(): void {
    const { w, h, dpr } = this.viewport.peek();
    const a = this.artboard.peek();
    const z = fitZoom(w, h, a.w, a.h, dpr);
    const c = centerPan(w, h, a.w, a.h, z, dpr);
    batch(() => {
      this.zoom.value = z;
      this.panX.value = c.panX;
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
