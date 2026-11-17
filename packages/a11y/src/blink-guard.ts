/**
 * `BlinkGuard`: no node blinks faster than the flash rule allows, whoever makes it blink.
 *
 * `HitFlash` and `Lifetime` ask the `FlashGuard` before they start. A blink timeline (`hp_fill.visible 0:1 3:0` looping),
 * or a script that toggles `visible`, does not ask anyone, so this watches every node's `visible` bit once a frame, after
 * the scene advanced and before it is drawn. A node that goes hidden counts as a flash start in its own region. When the
 * guard says no, the node is put back to shown, so a strobe becomes one steady picture (WCAG 2.3.1: no more than three
 * flashes in any one second). Under reduced motion the limit is one a second.
 *
 * The scan is a loop over a `Uint8Array`; it allocates nothing and touches only nodes whose bit changed.
 */
import { NF, type Scene } from "@griddle/core";
import { FlashGuard, type ReducedMotion } from "@griddle/fx";

const SHOWN = NF.activeInHierarchy;

/**
 * Watches one scene's `visible` flags.
 *
 * @example
 * const blink = new BlinkGuard(scene, new FlashGuard(3, 1000), new FlashGuard(1, 1000), motion);
 * scene.advance(dt);
 * blink.update();
 */
export class BlinkGuard {
  /** Hides refused so far. */
  refused = 0;
  /** Set false to stop watching. */
  enabled = true;

  /** The `visible` bit each node had at the last scan (1 for slots not seen yet). */
  #prev = new Uint8Array(0);

  constructor(
    readonly scene: Scene,
    /** The limit while motion is allowed. */
    readonly normal: FlashGuard,
    /** The limit while the player wants reduced motion. */
    readonly strict: FlashGuard,
    readonly motion: ReducedMotion,
  ) {}

  /** Scans the flags. Call once per frame after `scene.advance` and before drawing. */
  update(): void {
    if (!this.enabled) return;
    const scene = this.scene;
    const flags = scene.flags;
    const n = scene.nodes.length;
    if (this.#prev.length < n) {
      let size = Math.max(64, this.#prev.length);
      while (size < n) size *= 2;
      const next = new Uint8Array(size).fill(NF.visible);
      next.set(this.#prev);
      this.#prev = next;
    }
    const prev = this.#prev;
    const time = scene.time;
    for (let slot = 0; slot < n; slot++) {
      const f = flags[slot]!;
      const v = f & NF.visible;
      if (v === prev[slot]) continue;
      if (v === 0) {
        const node = scene.nodes[slot];
        // A node that is gone, pooled or switched off is not blinking, whatever its bit says.
        if (node === null || node === undefined || node.pooled || (f & SHOWN) === 0) {
          prev[slot] = v;
          continue;
        }
        const guard = this.motion.on ? this.strict : this.normal;
        if (!guard.requestClock(slot, time)) {
          flags[slot] = f | NF.visible | NF.dirty;
          this.refused++;
          continue;
        }
      }
      prev[slot] = v;
    }
  }

  /** Forgets what it saw (the scene restarted). */
  reset(): void {
    this.#prev = new Uint8Array(0);
    this.normal.clear();
    this.strict.clear();
  }
}
