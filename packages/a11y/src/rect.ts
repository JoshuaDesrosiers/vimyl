/**
 * Where a node is on the artboard, in artboard pixels, with the same layout rules as `SceneRenderer` (rounded positions
 * added up from the root, the camera's scroll subtracted, sprite sizes from the assets, a progress node's track inside its
 * nine-slice parent, text laid out in its parent's box). `rect.test.ts` checks the numbers against the draw list the renderer
 * really produces, so the two cannot drift apart unnoticed.
 *
 * Nothing here allocates: results go into a caller's `Int32Array`.
 */
import type { Scene, SceneNode } from "@griddle/core";
import type { RenderAssets, NineSliceRule } from "@griddle/render";

const NO_INSETS: NineSliceRule = { top: 0, right: 0, bottom: 0, left: 0, tile: false };

/**
 * Computes node rectangles for one scene and its render assets.
 *
 * @example
 * const rects = new NodeRects(scene, assets);
 * const out = new Int32Array(4);
 * rects.rectOf(scene.find("hp_bar")!, out); // [38, 32, 52, 6]
 */
export class NodeRects {
  readonly #origin = new Int32Array(2);

  constructor(
    readonly scene: Scene,
    readonly assets: RenderAssets,
  ) {}

  /**
   * Writes `x, y, w, h` of the node (artboard pixels, the camera's scroll applied) to `out[0..3]`, plus an optional whole-pixel
   * `shakeX, shakeY` added to the view. Returns true when the rectangle has an area.
   *
   * @example
   * if (rects.rectOf(node, out)) draw(out[0], out[1], out[2], out[3]);
   */
  rectOf(node: SceneNode, out: Int32Array, shakeX = 0, shakeY = 0): boolean {
    const scene = this.scene;
    const cam = scene.camera.slot;
    const ox = (0 - Math.round(scene.px[cam]!) + shakeX) | 0;
    const oy = (0 - Math.round(scene.py[cam]!) + shakeY) | 0;
    this.#originOf(node.parent, ox, oy);
    const pox = this.#origin[0]!;
    const poy = this.#origin[1]!;
    const x = (pox + Math.round(scene.px[node.slot]!)) | 0;
    const y = (poy + Math.round(scene.py[node.slot]!)) | 0;
    let w = 0;
    let h = 0;
    let rx = x;
    let ry = y;
    switch (node.type) {
      case "sprite": {
        const s = this.assets.sprite(node.sprite);
        if (s !== undefined) {
          w = s.w;
          h = s.h;
        }
        break;
      }
      case "progress": {
        w = Math.round(scene.pw[node.slot]!) | 0;
        h = Math.round(scene.ph[node.slot]!) | 0;
        const parent = node.parent;
        if (parent !== null && parent.type === "nineslice") {
          const r = this.assets.nineSlices.get(parent.sprite) ?? NO_INSETS;
          rx = (pox + r.left) | 0;
          ry = (poy + r.top) | 0;
          w = (Math.round(scene.pw[parent.slot]!) - r.left - r.right) | 0;
          h = (Math.round(scene.ph[parent.slot]!) - r.top - r.bottom) | 0;
        } else if (parent !== null && scene.pw[parent.slot]! > 0 && scene.ph[parent.slot]! > 0) {
          rx = pox;
          ry = poy;
          w = Math.round(scene.pw[parent.slot]!) | 0;
          h = Math.round(scene.ph[parent.slot]!) | 0;
        }
        break;
      }
      case "text": {
        const text = node.text;
        const font = this.assets.fontOf(node.font);
        const gh = font.glyphH * node.fontSize;
        w = text.length === 0 ? 0 : font.width(text) * node.fontSize;
        h = text.length === 0 ? 0 : gh;
        const parent = node.parent;
        const box = parent !== null ? Math.round(scene.pw[parent.slot]!) | 0 : 0;
        const boxH = parent !== null ? Math.round(scene.ph[parent.slot]!) | 0 : 0;
        const align = node.align;
        if (box > 0 && boxH > 0) {
          if (align === "center") rx = x + ((box - w) >> 1);
          else if (align === "right") rx = x + box - w;
          ry = y + ((boxH - gh) >> 1);
        } else if (align === "center") rx = x - (w >> 1);
        else if (align === "right") rx = x - w;
        break;
      }
      default:
        w = Math.round(scene.pw[node.slot]!) | 0;
        h = Math.round(scene.ph[node.slot]!) | 0;
        break;
    }
    out[0] = rx;
    out[1] = ry;
    out[2] = w;
    out[3] = h;
    return w > 0 && h > 0;
  }

  /** Origin of `n`'s children: the view offset plus the rounded positions of `n` and its ancestors (the root excluded). */
  #originOf(n: SceneNode | null, ox: number, oy: number): void {
    const scene = this.scene;
    let x = ox;
    let y = oy;
    for (let p = n; p !== null && p !== scene.root; p = p.parent) {
      x = (x + Math.round(scene.px[p.slot]!)) | 0;
      y = (y + Math.round(scene.py[p.slot]!)) | 0;
    }
    this.#origin[0] = x;
    this.#origin[1] = y;
  }
}
