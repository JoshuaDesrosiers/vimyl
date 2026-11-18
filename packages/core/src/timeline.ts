/**
 * Frame based timelines with hold keys.
 *
 * A track holds a value from its key frame until the next key. Before the first key the
 * node keeps (or goes back to) its base value. A track writes to its node only when the
 * active key changes, so a steady frame writes nothing.
 *
 * Position tracks (`x`, `y`) are **relative**: a key is an offset added to wherever the node
 * is (its rest position, or where physics or a script moved it), not an absolute position.
 * The track remembers the offset it applied and swaps it for the next one, so animation
 * composes with movement instead of snapping the node back.
 */
import type { SceneNode } from "./node";
import type { PropAccessor, PropValue } from "./props";

/** One animated property of one node. */
export interface Track {
  readonly node: SceneNode;
  readonly prop: PropAccessor;
  /** Key frames, ascending. */
  readonly frames: Int32Array;
  readonly values: readonly PropValue[];
  /** The property's value before any timeline touched it. */
  readonly base: PropValue;
  /** Index of the key currently applied, -1 for the base value. */
  last: number;
  /** Position track: keys are offsets added to the node's current value (see the module comment). */
  readonly relative: boolean;
  /** The offset a relative track currently has applied (0 when none). */
  applied: number;
}


/** A compiled timeline. */
export interface Timeline {
  readonly name: string;
  /** Length in frames. */
  readonly frames: number;
  readonly fps: number;
  readonly loop: boolean;
  readonly tracks: readonly Track[];
}

/**
 * Index of the last key at or before `frame`, or -1. Binary search.
 *
 * @example
 * keyIndex(Int32Array.of(0, 4, 8), 5); // 1
 */
export function keyIndex(frames: Int32Array, frame: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]! <= frame) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * The frame a timeline shows after `elapsedMs`. Looping timelines wrap; others hold their last frame.
 *
 * @example
 * frameAt(timeline, 500); // 4 for an 8 fps timeline
 */
export function frameAt(tl: Timeline, elapsedMs: number): number {
  if (!(elapsedMs > 0)) return 0;
  const f = Math.floor((elapsedMs * tl.fps) / 1000);
  return tl.loop ? f % tl.frames : f < tl.frames ? f : tl.frames - 1;
}

/** True when a non-looping timeline has played all its frames. */
export function timelineEnded(tl: Timeline, elapsedMs: number): boolean {
  return !tl.loop && (elapsedMs * tl.fps) / 1000 >= tl.frames;
}

/**
 * Applies a timeline at `elapsedMs` since it started. With `force`, every track writes even if its key did not change.
 *
 * @example
 * applyTimeline(tl, now - enteredAt, false);
 */
export function applyTimeline(tl: Timeline, elapsedMs: number, force: boolean): void {
  const f = frameAt(tl, elapsedMs);
  const tracks = tl.tracks;
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i]!;
    const k = keyIndex(t.frames, f);
    if (k === t.last && !force) continue;
    t.last = k;
    if (t.relative) {
      const off = k < 0 ? 0 : (t.values[k] as number);
      t.prop.set(t.node, (t.prop.get(t.node) as number) - t.applied + off);
      t.applied = off;
    } else t.prop.set(t.node, k < 0 ? t.base : t.values[k]!);
  }
}

/**
 * Puts every property the timeline wrote back to its base value and forgets the applied keys.
 * Returns nothing; callers re-assert bindings for the same properties afterwards.
 *
 * @example
 * restoreTimeline(oldTimeline);
 */
export function restoreTimeline(tl: Timeline): void {
  const tracks = tl.tracks;
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i]!;
    if (t.relative) {
      if (t.applied !== 0) t.prop.set(t.node, (t.prop.get(t.node) as number) - t.applied);
      t.applied = 0;
    } else if (t.last >= 0) t.prop.set(t.node, t.base);
    t.last = -1;
  }
}
