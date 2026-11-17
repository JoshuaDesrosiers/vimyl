/**
 * Standalone timeline playback: the editor's preview and scrubber, and one-shot effects that
 * are not part of a state machine. Kept apart from `Scene` so shipped games that only use
 * machines do not carry it.
 */
import type { Scene } from "./scene";
import { applyTimeline } from "./timeline";

/**
 * Plays a timeline by name outside any state machine. Returns false when it does not exist.
 *
 * @example
 * playTimeline(scene, "hurt_flash");
 */
export function playTimeline(scene: Scene, name: string): boolean {
  const tl = scene.timelines.get(name);
  if (tl === undefined) return false;
  stopTimeline(scene, name);
  for (let i = 0; i < tl.tracks.length; i++) tl.tracks[i]!.last = -1;
  scene.playbacks.push({ tl, start: scene.time.now | 0 });
  return true;
}

/**
 * Stops a standalone timeline and puts the properties it wrote back to their base values.
 *
 * @example
 * stopTimeline(scene, "hurt_flash");
 */
export function stopTimeline(scene: Scene, name: string): void {
  for (let i = scene.playbacks.length - 1; i >= 0; i--) {
    const p = scene.playbacks[i]!;
    if (p.tl.name !== name) continue;
    scene.playbacks.splice(i, 1);
    for (let k = 0; k < p.tl.tracks.length; k++) {
      const t = p.tl.tracks[k]!;
      if (t.last >= 0) t.prop.set(t.node, t.base);
      t.last = -1;
    }
    scene.onTimelineRestore(p.tl);
  }
}

/**
 * Shows a timeline at a frame (the editor's scrubber) without starting playback.
 *
 * @example
 * scrubTimeline(scene, "idle_float", 4);
 */
export function scrubTimeline(scene: Scene, name: string, frame: number): boolean {
  const tl = scene.timelines.get(name);
  if (tl === undefined) return false;
  applyTimeline(tl, ((frame + 0.5) * 1000) / tl.fps, true);
  return true;
}
