/** `HitFlash`: a solid tint on the node's sprite. */
import { Component, fields } from "@griddle/core";
import { fxOf } from "./state";

/** Most frames a flash lasts. */
export const MAX_FLASH_FRAMES = 10;

/**
 * Tints the node's sprite one solid palette color for `frames` frames (at most 10) when `play()` is called.
 * It is one steady flash, never a strobe, and a node starts at most three flashes a second: a call within
 * 334 ms of the last start is ignored. With `respectReducedMotion` on (the default) it does nothing while the
 * player asks for reduced motion.
 *
 * @example
 * this.get(HitFlash)?.play();
 * // grd: HitFlash { color: r  frames: 4 }
 */
export class HitFlash extends Component {
  static category = "Effects";
  static {
    fields(this, {
      color: { type: "color" },
      frames: { type: "int", min: 1, max: MAX_FLASH_FRAMES, tooltip: "Frames the sprite stays tinted (at most 10)" },
      respectReducedMotion: { tooltip: "Turn this effect off while the player's system asks for reduced motion" },
    });
  }
  color = "r";
  frames = 4;
  respectReducedMotion = true;

  /** The frame after which the tint is removed, or -1 when idle. */
  private endFrame = -1;

  /**
   * Starts a flash. Returns false when it was refused (reduced motion, or the node flashed too recently).
   *
   * @example
   * const started = hitFlash.play();
   */
  play(): boolean {
    const fx = fxOf(this.scene);
    if (this.respectReducedMotion && fx.motion.on) return false;
    const slot = this.node.slot;
    const time = this.scene.time;
    if (!fx.guard.requestClock(slot, time)) return false;
    const frames = this.frames < 1 ? 1 : this.frames > MAX_FLASH_FRAMES ? MAX_FLASH_FRAMES : this.frames | 0;
    this.endFrame = time.frame + frames;
    fx.setTint(slot, this.color.charCodeAt(0));
    return true;
  }

  /** True while the tint shows. */
  get flashing(): boolean {
    return this.endFrame >= 0;
  }

  lateUpdate(): void {
    if (this.endFrame >= 0 && this.scene.time.frame >= this.endFrame) this.stop();
  }

  onDisable(): void {
    this.stop();
  }

  private stop(): void {
    this.endFrame = -1;
    fxOf(this.scene).setTint(this.node.slot, 0);
  }
}

