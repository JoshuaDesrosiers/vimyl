/** `Camera`: the view rectangle of a camera node. */
import { Component, NF, fields } from "@griddle/core";
import { fxOf } from "./state";

/**
 * Makes a `camera` node a camera: `width` x `height` is the view in native pixels, `background` the palette char the
 * view clears to, and `pixelSnap` keeps `CameraFollow` on whole pixels. The scene camera is the first `camera` node;
 * any other camera node with this component is an extra camera that renders into a `CameraTarget`
 * (picture-in-picture, minimap) with its own position, size and post effects. The post effects on a camera node
 * run on that camera's view, in component order.
 *
 * @example
 * // grd: camera main { Camera { }  Scanlines { } }
 */
export class Camera extends Component {
  static category = "Camera";
  static {
    fields(this, { width: { type: "int", min: 1 }, height: { type: "int", min: 1 }, pixelSnap: {}, background: { type: "color" } });
  }
  width = 96;
  height = 64;
  pixelSnap = true;
  background = "k";

  onEnable(): void {
    const fx = fxOf(this.scene);
    fx.cameras.push(this);
    if (this.node === this.scene.camera) fx.camera = this;
    this.apply();
  }

  onDisable(): void {
    const fx = fxOf(this.scene);
    const at = fx.cameras.indexOf(this);
    if (at >= 0) fx.cameras.splice(at, 1);
    if (fx.camera === this) fx.camera = null;
  }

  /** Field edits while playing change the view on the next frame. */
  update(): void {
    this.apply();
  }

  private apply(): void {
    const scene = this.scene;
    const slot = this.node.slot;
    const w = this.width;
    const h = this.height;
    if (scene.pw[slot] !== w || scene.ph[slot] !== h) {
      scene.pw[slot] = w;
      scene.ph[slot] = h;
      scene.flags[slot] = scene.flags[slot]! | NF.dirty;
    }
  }
}

