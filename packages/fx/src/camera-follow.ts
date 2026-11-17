/** `CameraFollow`: scrolls the camera to keep a node in view. */
import { Component, NF, fields, type SceneNode } from "@griddle/core";
import { Camera } from "./camera";
import { locate } from "./locate";
import { fxOf } from "./state";

const at = new Float64Array(2);

/**
 * Follows `target` with a pixel `deadzone`: the camera does not move while the target's center stays within `deadzone` px
 * of the view's center, and otherwise moves just far enough to bring it back. It moves in whole pixels when the
 * camera's `pixelSnap` is on. `bounds` (minX, minY, maxX, maxY in world px; empty for none) keeps the whole view inside a region.
 *
 * @example
 * // grd: camera main { Camera { }  CameraFollow { target: ghost  deadzone: 8  bounds: [0, 0, 320, 64] } }
 */
export class CameraFollow extends Component {
  static category = "Camera";
  static {
    fields(this, {
      target: { type: "node", default: "ghost" },
      deadzone: { type: "int", min: 0 },
      bounds: { type: "list", of: "number", tooltip: "World limits of the view as minX, minY, maxX, maxY; empty means none" },
    });
  }
  target: SceneNode | null = null;
  deadzone = 8;
  bounds: number[] = [];

  lateUpdate(): void {
    const t = this.target;
    if (t === null) return;
    const scene = this.scene;
    locate(fxOf(scene), t, at);
    const slot = this.node.slot;
    const w = scene.pw[slot]!;
    const h = scene.ph[slot]!;
    const dz = this.deadzone;
    let x = scene.px[slot]!;
    let y = scene.py[slot]!;
    const dx = at[0]! - (x + w / 2);
    const dy = at[1]! - (y + h / 2);
    if (dx > dz) x += dx - dz;
    else if (dx < -dz) x += dx + dz;
    if (dy > dz) y += dy - dz;
    else if (dy < -dz) y += dy + dz;
    const cam = this.get(Camera);
    if (cam === null || cam.pixelSnap) {
      x = Math.round(x);
      y = Math.round(y);
    }
    const b = this.bounds;
    if (b.length >= 4) {
      x = Math.max(b[0]!, Math.min(x, b[2]! - w));
      y = Math.max(b[1]!, Math.min(y, b[3]! - h));
    }
    if (x !== scene.px[slot] || y !== scene.py[slot]) {
      scene.px[slot] = x;
      scene.py[slot] = y;
      scene.flags[slot] = scene.flags[slot]! | NF.dirty;
    }
  }
}

