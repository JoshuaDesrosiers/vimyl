/** `CameraShake`: kicks the scene camera by random whole pixels. */
import { Component, fields } from "@griddle/core";
import { fxOf } from "./state";

/**
 * Shakes the scene camera: `kick()` sets the strength to `amplitude` px (or the number you pass), and every frame the
 * strength falls by `decay` px per second. Each frame the view moves by a random whole-pixel offset up to the current
 * strength in each direction. With `respectReducedMotion` on (the default) it does nothing while the player asks for
 * reduced motion.
 *
 * @example
 * this.scene.camera.get(CameraShake)?.kick();
 * // grd: CameraShake { amplitude: 2  decay: 10 }
 */
export class CameraShake extends Component {
  static category = "Camera";
  static {
    fields(this, {
      amplitude: { type: "int", min: 0 },
      decay: { min: 0 },
      respectReducedMotion: { tooltip: "Turn this effect off while the player's system asks for reduced motion" },
    });
  }
  amplitude = 2;
  decay = 10;
  respectReducedMotion = true;

  /** Strength left, in px. */
  private strength = 0;

  /**
   * Starts a shake. Does nothing under reduced motion (unless `respectReducedMotion` is off).
   *
   * @example
   * shake.kick(4);
   */
  kick(strength: number = this.amplitude): void {
    if (this.respectReducedMotion && fxOf(this.scene).motion.on) return;
    if (strength > this.strength) this.strength = strength;
  }

  /** True while the view is shaking. */
  get shaking(): boolean {
    return this.strength > 0;
  }

  lateUpdate(dt: number): void {
    const scene = this.scene;
    if (this.node !== scene.camera) return;
    const fx = fxOf(scene);
    if (this.respectReducedMotion && fx.motion.on) this.strength = 0;
    const s = this.strength - this.decay * dt;
    this.strength = s > 0 ? s : 0;
    const r = Math.round(this.strength) | 0;
    fx.shakeX = r > 0 ? fx.rng.signed(r) : 0;
    fx.shakeY = r > 0 ? fx.rng.signed(r) : 0;
  }

  onDisable(): void {
    this.strength = 0;
    const fx = fxOf(this.scene);
    fx.shakeX = 0;
    fx.shakeY = 0;
  }
}

