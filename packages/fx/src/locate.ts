/**
 * Where a node is in the world, for effects that start or follow at a node.
 */
import type { SceneNode } from "@griddle/core";
import type { FxState } from "./state";

/**
 * Writes the world position of the center of `node` into `out[0], out[1]` (artboard px, before the camera
 * scrolls the view). A node with no size of its own (a sprite) uses its sprite's size when the assets are
 * known. Results go into a typed array because a number returned from a call that is not inlined is boxed.
 *
 * @example
 * const at = new Float64Array(2);
 * locate(fx, node, at);
 */
export function locate(fx: FxState, node: SceneNode, out: Float64Array): void {
  const s = fx.scene;
  let x = 0;
  let y = 0;
  for (let n: SceneNode | null = node; n !== null; n = n.parent) {
    x += s.px[n.slot]!;
    y += s.py[n.slot]!;
  }
  let w = s.pw[node.slot]!;
  let h = s.ph[node.slot]!;
  if (!(w > 0 && h > 0)) {
    const a = fx.assets;
    const sprite = a === null ? undefined : a.sprite(node.sprite);
    if (sprite !== undefined) {
      w = sprite.w;
      h = sprite.h;
    }
  }
  out[0] = x + w / 2;
  out[1] = y + h / 2;
}

