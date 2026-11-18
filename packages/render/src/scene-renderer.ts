/**
 * Turns a `@griddle/core` scene into a draw list and drives a backend with it.
 *
 * Layout rules (all positions are rounded to whole pixels, parents first):
 * - `rect` fills its box with the palette char in `fill`.
 * - `sprite` draws frame `floor(frame) mod frameCount` at its position.
 * - `nineslice` expands (cached) into corners 1:1 and stretched or tiled edges and center.
 * - `progress` stretches its sprite over `value` of the inside of a nine-slice parent
 *   (inset by that nine-slice's rule), or over its own box when the parent is not a nine-slice.
 * - `text` draws bitmap glyphs. Inside a parent that has a size, the text is laid out in that
 *   parent's box (horizontal by `align`, vertically centered, own position as an offset). Without
 *   such a parent `at` is the anchor: its left edge, center or right edge by `align`.
 * - `camera` and `group` draw nothing themselves. Invisible, inactive and pooled nodes (and their
 *   subtrees) are skipped. The camera node's position scrolls the world.
 * - a rect or nine-slice with `size fit` takes the size of its widest and tallest visible text child, plus its padding on
 *   both sides and, for a nine-slice, its border (the rule's insets). It is laid out before it is drawn, every frame, so a
 *   bound label resizes its button at once.
 * - a rect or nine-slice with `clip` clips its descendants to its box (intersected with any outer clip): a clipping mask.
 * - an artboard with `fit` (`scene.fitPad >= 0`) gets the size of its drawn content plus the padding: the camera's box is set
 *   after the nodes are laid out, so the frame (and the player's canvas) follows the content.
 * - `opacity` multiplies down the tree (a fully transparent subtree is skipped); `blend` applies to the node and to
 *   the descendants that keep `normal`. Both travel as look bits on the quads (see `lookBits`).
 *
 * Nothing here allocates per frame.
 */
import { NF, type Scene, type SceneNode } from "@griddle/core";
import type { RenderAssets } from "./assets";
import type { Backend, FrameTarget, PostPass } from "./backend";
import { DrawList, lookBits } from "./draw-list";
import { NineSliceCache, type NineSliceRule } from "./nine-slice";
import { frameOf } from "./paint-map";

const SHOWN = NF.visible | NF.activeInHierarchy;
/** The effects of a renderer without `@griddle/fx`: none. */
const NO_FX: RenderFx = { tintColor: () => -1, shakeX: 0, shakeY: 0, overlay() {} };
const NO_INSETS: NineSliceRule = { top: 0, right: 0, bottom: 0, left: 0, tile: false };

/**
 * What `@griddle/fx` hands the renderer: per-node effects the scene graph does not carry, camera shake and
 * the particles. Every method is called per frame (`tintColor` once per sprite), so an implementation must not allocate. Numbers are integers, so no call boxes a double.
 * The implementation resolves palette chars with the same `RenderAssets` the renderer draws with.
 *
 * @example
 * renderer.fx = fxOf(scene); // from @griddle/fx
 */
export interface RenderFx {
  /** Packed `slot << 8 | index` of the color the node's sprite is drawn in as one solid silhouette (a hit flash), or -1. */
  tintColor(slot: number): number;
  /** Whole-pixel offset the main camera's shake adds to the view. */
  readonly shakeX: number;
  readonly shakeY: number;
  /** Appends the particles (world space; `ox, oy` is the view offset) to the draw list, after every node. */
  overlay(list: DrawList, ox: number, oy: number): void;
}
/**
 * Draws scenes with one set of assets.
 *
 * @example
 * const renderer = new SceneRenderer(assets);
 * renderer.render(backend, scene, passes, scale);
 */
export class SceneRenderer {
  /** The draw list of the last `draw`. fx code (particles, trails) may append to it before submit. */
  readonly list = new DrawList();
  /** Packed clear color of the frame. Defaults to the first artboard's `bg`. */
  background: number;
  /** Effects, when `@griddle/fx` is in use. */
  fx: RenderFx = NO_FX;
  #slices = new NineSliceCache();
  #target: FrameTarget = { w: 0, h: 0, clear: 0 };
  /** The current clip rectangle while drawing (`#cw < 0`: none). */
  #cx = 0;
  #cy = 0;
  #cw = -1;
  #ch = -1;
  /** The right and bottom edge of everything drawn this frame (artboard fit). */
  #bx = 0;
  #by = 0;

  constructor(readonly assets: RenderAssets) {
    const names = Object.keys(assets.backgrounds);
    this.background = names.length > 0 ? assets.backgrounds[names[0]!]! : 0;
  }

  /** Forgets cached nine-slice geometry. Call after the assets' rules changed. */
  invalidate(): void {
    this.#slices.clear();
  }

  /** Nine-slice expansions computed so far (cache misses). */
  get sliceExpansions(): number {
    return this.#slices.computed;
  }

  /**
   * Rebuilds the draw list from the scene.
   *
   * @example
   * renderer.draw(scene);
   * backend.submit(renderer.list);
   */
  draw(scene: Scene, cam: SceneNode = scene.camera): void {
    this.list.clear();
    const fx = this.fx;
    // Only the scene camera shakes. `0 - x`, not `-x`: -0 is a double and would be boxed on every call.
    const main = cam === scene.camera;
    const ox = (0 - Math.round(scene.px[cam.slot]!) + (main ? fx.shakeX : 0)) | 0;
    const oy = (0 - Math.round(scene.py[cam.slot]!) + (main ? fx.shakeY : 0)) | 0;
    this.#cw = -1;
    this.#ch = -1;
    this.#bx = 0;
    this.#by = 0;
    this.#children(scene, scene.root, ox, oy, 255, 0);
    if (scene.fitPad >= 0 && main) {
      // Content edges are in view coordinates; the camera's own offset is added back.
      const pad = scene.fitPad | 0;
      scene.pw[cam.slot] = Math.max(1, (this.#bx - ox + pad) | 0);
      scene.ph[cam.slot] = Math.max(1, (this.#by - oy + pad) | 0);
    }
    this.list.look = 0;
    this.list.clip(0, 0, -1, -1);
    fx.overlay(this.list, ox, oy);
  }

  /**
   * One whole frame: draw, begin, submit, post, present.
   *
   * @example
   * renderer.render(backend, scene, passes, computeLayout(w, h, dpr, 96, 64).scale);
   */
  render(backend: Backend, scene: Scene, passes: readonly PostPass[], scale: number): void {
    this.draw(scene);
    const t = this.#target;
    // The view is the camera node's size, which is the artboard's unless a `Camera` component says otherwise.
    const cam = scene.camera;
    const vw = scene.pw[cam.slot]! | 0;
    const vh = scene.ph[cam.slot]! | 0;
    t.w = vw > 0 ? vw : scene.width;
    t.h = vh > 0 ? vh : scene.height;
    // Only when it changed: a color above 2^31 stored in an object field can cost a heap number every frame.
    const bg = this.background;
    if (t.clear !== bg) t.clear = bg;
    backend.begin(t);
    backend.submit(this.list);
    if (passes.length > 0) backend.post(passes);
    backend.present(scale);
  }

  #children(scene: Scene, parent: SceneNode, ox: number, oy: number, alpha: number, blend: number): void {
    const kids = parent.children;
    for (let i = 0; i < kids.length; i++) this.#node(scene, kids[i]!, ox, oy, alpha, blend);
  }

  #node(scene: Scene, n: SceneNode, ox: number, oy: number, parentAlpha: number, parentBlend: number): void {
    const slot = n.slot;
    if ((scene.flags[slot]! & SHOWN) !== SHOWN || n.pooled) return;
    // Integer alpha 0..255, multiplied down the tree; an own blend mode replaces the inherited one.
    const alpha = ((parentAlpha * ((scene.popacity[slot]! * 255 + 0.5) | 0) + 127) / 255) | 0;
    if (alpha <= 0) return;
    if (n.fit) this.#fit(scene, n);
    const own = scene.pblend[slot]!;
    const blend = own !== 0 ? own : parentBlend;
    this.list.look = lookBits(alpha, blend);
    // `| 0` keeps every coordinate an int32: doubles passed to a call that is not inlined are boxed on the heap.
    const x = (ox + Math.round(scene.px[slot]!)) | 0;
    const y = (oy + Math.round(scene.py[slot]!)) | 0;
    switch (n.type) {
      case "rect":
        this.#rect(scene, n, x, y);
        break;
      case "sprite":
        this.#sprite(scene, n, x, y);
        break;
      case "nineslice":
        this.#nineSlice(scene, n, x, y);
        break;
      case "progress":
        this.#progress(scene, n, x, y, ox, oy);
        break;
      case "text":
        this.#text(scene, n, x, y);
        break;
      default:
        break;
    }
    if (n.children.length > 0) {
      if (n.clip) {
        // Clip the subtree to this node's box (inside any outer clip), then put the outer clip back.
        const px = this.#cx;
        const py = this.#cy;
        const pw = this.#cw;
        const ph = this.#ch;
        let x0 = x;
        let y0 = y;
        let x1 = (x + Math.round(scene.pw[slot]!)) | 0;
        let y1 = (y + Math.round(scene.ph[slot]!)) | 0;
        if (pw >= 0) {
          if (px > x0) x0 = px;
          if (py > y0) y0 = py;
          if (px + pw < x1) x1 = (px + pw) | 0;
          if (py + ph < y1) y1 = (py + ph) | 0;
        }
        this.#cx = x0;
        this.#cy = y0;
        this.#cw = x1 > x0 ? (x1 - x0) | 0 : 0;
        this.#ch = y1 > y0 ? (y1 - y0) | 0 : 0;
        this.list.clip(this.#cx, this.#cy, this.#cw, this.#ch);
        this.#children(scene, n, x, y, alpha, blend);
        this.#cx = px;
        this.#cy = py;
        this.#cw = pw;
        this.#ch = ph;
        this.list.clip(px, py, pw, ph);
      } else this.#children(scene, n, x, y, alpha, blend);
    }
  }

  #fit(scene: Scene, n: SceneNode): void {
    let w = 0;
    let h = 0;
    const kids = n.children;
    for (let i = 0; i < kids.length; i++) {
      const c = kids[i]!;
      if (c.type !== "text" || (scene.flags[c.slot]! & SHOWN) !== SHOWN || c.text.length === 0) continue;
      const font = this.assets.fontOf(c.font);
      const k = c.fontSize;
      const tw = font.width(c.text) * k;
      const th = font.glyphH * k;
      if (tw > w) w = tw;
      if (th > h) h = th;
    }
    let bw = 0;
    let bh = 0;
    if (n.type === "nineslice") {
      const r = this.assets.nineSlices.get(n.sprite);
      if (r !== undefined) {
        bw = r.left + r.right;
        bh = r.top + r.bottom;
      }
    }
    // At least one pixel of middle, so a nine-slice's center can stretch.
    scene.pw[n.slot] = (bw + 2 * n.padX + (w > 0 ? w : 1)) | 0;
    scene.ph[n.slot] = (bh + 2 * n.padY + (h > 0 ? h : 1)) | 0;
  }

  #grow(x1: number, y1: number): void {
    // Inside a clipping node only what can show counts (a shine that sweeps past the button does not widen the artboard).
    if (this.#cw >= 0) {
      if (x1 > this.#cx + this.#cw) x1 = (this.#cx + this.#cw) | 0;
      if (y1 > this.#cy + this.#ch) y1 = (this.#cy + this.#ch) | 0;
    }
    if (x1 > this.#bx) this.#bx = x1;
    if (y1 > this.#by) this.#by = y1;
  }

  #rect(scene: Scene, n: SceneNode, x: number, y: number): void {
    const fill = n.fill;
    if (fill.length === 0) return;
    const c = this.assets.colorOf(fill.charCodeAt(0));
    if (c < 0) return;
    const w = Math.round(scene.pw[n.slot]!) | 0;
    const h = Math.round(scene.ph[n.slot]!) | 0;
    this.#grow((x + w) | 0, (y + h) | 0);
    this.list.solid(x, y, w, h, c >> 8, c & 255);
  }

  #sprite(scene: Scene, n: SceneNode, x: number, y: number): void {
    const s = this.assets.sprite(n.sprite);
    if (s === undefined) return;
    const f = frameOf(scene.pframe[n.slot]!, s.frameCount);
    this.#grow((x + s.w) | 0, (y + s.h) | 0);
    const fx = this.fx;
    // A hit flash: the whole silhouette in one palette color.
    const c = fx.tintColor(n.slot);
    if (c >= 0) this.list.mask(x, y, s.w, s.h, s.frames[f * 2]!, s.frames[f * 2 + 1]!, c >> 8, c & 255);
    else this.list.sprite(x, y, s.w, s.h, s.frames[f * 2]!, s.frames[f * 2 + 1]!, s.slot, 0);
  }

  #nineSlice(scene: Scene, n: SceneNode, x: number, y: number): void {
    const s = this.assets.sprite(n.sprite);
    if (s === undefined) return;
    const w = Math.round(scene.pw[n.slot]!) | 0;
    const h = Math.round(scene.ph[n.slot]!) | 0;
    if (w <= 0 || h <= 0) return;
    const f = frameOf(scene.pframe[n.slot]!, s.frameCount);
    const fx = s.frames[f * 2]!;
    const fy = s.frames[f * 2 + 1]!;
    const rule = this.assets.nineSlices.get(n.sprite);
    this.#grow((x + w) | 0, (y + h) | 0);
    if (rule === undefined) {
      this.list.push(x, y, w, h, fx, fy, s.w, s.h, s.slot, 0);
      return;
    }
    const e = this.#slices.get(n.slot, s.id, rule, s.w, s.h, w, h);
    const p = e.pieces;
    for (let i = 0; i < e.count; i++) {
      const o = i * 9;
      this.list.push((x + p[o]!) | 0, (y + p[o + 1]!) | 0, p[o + 2]! | 0, p[o + 3]! | 0, (fx + p[o + 4]!) | 0, (fy + p[o + 5]!) | 0, p[o + 6]! | 0, p[o + 7]! | 0, s.slot, p[o + 8]! | 0);
    }
  }

  #progress(scene: Scene, n: SceneNode, x: number, y: number, px: number, py: number): void {
    const s = this.assets.sprite(n.sprite);
    if (s === undefined) return;
    const parent = n.parent;
    let bx = x;
    let by = y;
    let maxW = Math.round(scene.pw[n.slot]!) | 0;
    let h = Math.round(scene.ph[n.slot]!) | 0;
    if (parent !== null && parent.type === "nineslice") {
      const r = this.assets.nineSlices.get(parent.sprite) ?? NO_INSETS;
      bx = (px + r.left) | 0;
      by = (py + r.top) | 0;
      maxW = (Math.round(scene.pw[parent.slot]!) - r.left - r.right) | 0;
      h = (Math.round(scene.ph[parent.slot]!) - r.top - r.bottom) | 0;
    } else if (parent !== null && scene.pw[parent.slot]! > 0 && scene.ph[parent.slot]! > 0) {
      bx = px;
      by = py;
      maxW = Math.round(scene.pw[parent.slot]!) | 0;
      h = Math.round(scene.ph[parent.slot]!) | 0;
    }
    const w = Math.round(maxW * scene.pvalue[n.slot]!) | 0;
    if (w <= 0 || h <= 0) return;
    this.list.push(bx, by, w, h, s.frames[0]!, s.frames[1]!, s.w, s.h, s.slot, 0);
  }

  #text(scene: Scene, n: SceneNode, x: number, y: number): void {
    const text = n.text;
    if (text.length === 0) return;
    const font = this.assets.fontOf(n.font);
    const k = n.fontSize;
    const gw = font.glyphW * k;
    const gh = font.glyphH * k;
    const adv = font.advance * k;
    const tw = font.width(text) * k;
    const parent = n.parent;
    const align = n.align;
    const box = parent !== null ? Math.round(scene.pw[parent.slot]!) | 0 : 0;
    const boxH = parent !== null ? Math.round(scene.ph[parent.slot]!) | 0 : 0;
    let tx = x;
    let ty = y;
    if (box > 0 && boxH > 0) {
      if (align === "center") tx = x + ((box - tw) >> 1);
      else if (align === "right") tx = x + box - tw;
      ty = y + ((boxH - gh) >> 1);
    } else if (align === "center") tx = x - (tw >> 1);
    else if (align === "right") tx = x - tw;

    this.#grow((tx + tw) | 0, (ty + gh) | 0);
    const color = n.color;
    let c = color.length > 0 ? this.assets.colorOf(color.charCodeAt(0)) : -1;
    if (c < 0) c = this.assets.defaultColor;
    const slot = c >> 8;
    const index = c & 255;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code === 32) continue;
      const g = font.glyph(code);
      this.list.mask(tx + i * adv, ty, gw, gh, font.x + g * font.glyphW, font.y, slot, index, font.glyphW, font.glyphH);
    }
  }
}
