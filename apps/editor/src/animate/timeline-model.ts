/**
 * Pure edits of a `TimelineNode`: the model behind the timeline editor. Every function takes the node and returns a new one
 * (the AST is immutable), or the same object when nothing would change, so the command layer can skip no-ops.
 *
 * A timeline is `frames` long and holds hold keys: a track's value stays at its last key until the next one. Keys of a track
 * are always sorted by frame with one key per frame, and every key is inside `0..frames-1` (the validator rejects anything else),
 * so every function here keeps those three facts true.
 */
import { ZERO_SPAN, type TimelineKeyNode, type TimelineNode, type TimelineTrackNode, type Value } from "@griddle/lang";

/** One key of one track: the track's index in `timeline.tracks` and the key's frame. */
export interface KeyRef {
  track: number;
  frame: number;
}

/** A string that identifies a key inside one timeline, for sets and keyed lists. */
export function keyId(track: number, frame: number): string {
  return `${track}:${frame}`;
}

/** The inverse of {@link keyId}, or `null` for text that is not one. */
export function parseKeyId(id: string): KeyRef | null {
  const m = /^(\d+):(\d+)$/.exec(id);
  return m === null ? null : { track: Number(m[1]), frame: Number(m[2]) };
}

/**
 * Index of the key at exactly `frame` in a sorted key list, or `-1`. Binary search.
 *
 * @example
 * indexOfKey(track.keys, 4);
 */
export function indexOfKey(keys: readonly TimelineKeyNode[], frame: number): number {
  let lo = 0;
  let hi = keys.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const f = keys[mid]!.frame;
    if (f === frame) return mid;
    if (f < frame) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

/**
 * Index of the last key at or before `frame` (the key whose value holds there), or `-1` before the first key.
 *
 * @example
 * indexAtOrBefore(track.keys, 5); // the key at frame 4 holds at frame 5
 */
export function indexAtOrBefore(keys: readonly TimelineKeyNode[], frame: number): number {
  let lo = 0;
  let hi = keys.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (keys[mid]!.frame <= frame) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * The value a track holds at `frame` (hold interpolation), or `null` before its first key, where the node keeps its own value.
 *
 * @example
 * valueAt(track, 6); // { t: "num", v: 1 } when the last key at or before frame 6 is `4:1`
 */
export function valueAt(track: TimelineTrackNode, frame: number): Value | null {
  const i = indexAtOrBefore(track.keys, frame);
  return i < 0 ? null : track.keys[i]!.value;
}

/** True when two values are the same literal. */
export function sameValue(a: Value, b: Value): boolean {
  if (a.t !== b.t) return false;
  switch (a.t) {
    case "num":
    case "bool":
    case "ident":
    case "str":
      return a.v === (b as typeof a).v;
    case "vec":
      return a.x === (b as typeof a).x && a.y === (b as typeof a).y;
    case "list": {
      const o = (b as typeof a).items;
      return a.items.length === o.length && a.items.every((v, i) => sameValue(v, o[i]!));
    }
  }
}

function key(frame: number, value: Value): TimelineKeyNode {
  return { kind: "key", frame, value, span: ZERO_SPAN };
}

function withTrack(tl: TimelineNode, index: number, track: TimelineTrackNode): TimelineNode {
  const tracks = tl.tracks.slice();
  tracks[index] = track;
  return { ...tl, tracks };
}

/** True when `frame` is a whole frame inside the timeline. */
export function inRange(tl: TimelineNode, frame: number): boolean {
  return Number.isInteger(frame) && frame >= 0 && frame < tl.frames;
}

/** The index of the track that animates `node.prop`, or `-1`. */
export function trackIndex(tl: TimelineNode, node: string, prop: string): number {
  return tl.tracks.findIndex((t) => t.node === node && t.prop === prop);
}

/**
 * Adds a track `node.prop` with no keys at the end. Returns the same timeline when the track already exists.
 *
 * @example
 * const next = addTrack(tl, "ghost", "y");
 */
export function addTrack(tl: TimelineNode, node: string, prop: string): TimelineNode {
  if (trackIndex(tl, node, prop) >= 0) return tl;
  const track: TimelineTrackNode = { kind: "track", node, prop, keys: [], span: ZERO_SPAN, comments: [] };
  return { ...tl, tracks: [...tl.tracks, track] };
}

/** Removes the track at `index`. */
export function removeTrack(tl: TimelineNode, index: number): TimelineNode {
  if (index < 0 || index >= tl.tracks.length) return tl;
  const tracks = tl.tracks.slice();
  tracks.splice(index, 1);
  return { ...tl, tracks };
}

/**
 * Puts a key of `value` at `frame` on the track `node.prop`, replacing the key already there, and creates the track when it does not
 * exist. Returns the same timeline when the frame is outside it or the key is already exactly that.
 *
 * @example
 * setKey(tl, "ghost", "frame", 4, { t: "num", v: 1 });
 */
export function setKey(tl: TimelineNode, node: string, prop: string, frame: number, value: Value): TimelineNode {
  if (!inRange(tl, frame)) return tl;
  let at = trackIndex(tl, node, prop);
  let base = tl;
  if (at < 0) {
    base = addTrack(tl, node, prop);
    at = base.tracks.length - 1;
  }
  const track = base.tracks[at]!;
  const i = indexOfKey(track.keys, frame);
  let keys: TimelineKeyNode[];
  if (i >= 0) {
    if (sameValue(track.keys[i]!.value, value)) return base;
    keys = track.keys.slice();
    keys[i] = { ...track.keys[i]!, value };
  } else {
    keys = track.keys.slice();
    let p = indexAtOrBefore(keys, frame) + 1;
    if (p < 0) p = 0;
    keys.splice(p, 0, key(frame, value));
  }
  return withTrack(base, at, { ...track, keys });
}

/**
 * Removes the referenced keys. Tracks stay, even when they end up with no keys, so a track the user made is not lost with its last key.
 *
 * @example
 * deleteKeys(tl, [{ track: 0, frame: 4 }]);
 */
export function deleteKeys(tl: TimelineNode, refs: readonly KeyRef[]): TimelineNode {
  if (refs.length === 0) return tl;
  const byTrack = new Map<number, Set<number>>();
  for (const r of refs) {
    let s = byTrack.get(r.track);
    if (s === undefined) byTrack.set(r.track, (s = new Set()));
    s.add(r.frame);
  }
  let out = tl;
  for (const [t, frames] of byTrack) {
    const track = tl.tracks[t];
    if (track === undefined) continue;
    const keys = track.keys.filter((k) => !frames.has(k.frame));
    if (keys.length !== track.keys.length) out = withTrack(out, t, { ...track, keys });
  }
  return out;
}

/** The refs of `refs` that name an existing key, sorted by track then frame, without duplicates. */
export function existingRefs(tl: TimelineNode, refs: readonly KeyRef[]): KeyRef[] {
  const seen = new Set<string>();
  const out: KeyRef[] = [];
  for (const r of refs) {
    const track = tl.tracks[r.track];
    const id = keyId(r.track, r.frame);
    if (track === undefined || seen.has(id) || indexOfKey(track.keys, r.frame) < 0) continue;
    seen.add(id);
    out.push({ track: r.track, frame: r.frame });
  }
  return out.sort((a, b) => a.track - b.track || a.frame - b.frame);
}

/**
 * The largest move of the referenced keys that is not more than `delta` in size and keeps all of them inside the timeline.
 *
 * @example
 * clampDelta(tl, refs, -99); // -(the smallest frame among refs)
 */
export function clampDelta(tl: TimelineNode, refs: readonly KeyRef[], delta: number): number {
  return clampDeltaOfExisting(tl, existingRefs(tl, refs), delta);
}

/** {@link clampDelta} for references that are already known to name keys. */
function clampDeltaOfExisting(tl: TimelineNode, refs: readonly KeyRef[], delta: number): number {
  const d = Math.trunc(delta);
  let min = Infinity;
  let max = -Infinity;
  for (const r of refs) {
    if (r.frame < min) min = r.frame;
    if (r.frame > max) max = r.frame;
  }
  if (min === Infinity) return 0;
  return Math.max(-min, Math.min(tl.frames - 1 - max, d));
}

/** Merges two lists of keys that are each sorted by frame and share no frame. */
function mergeByFrame(a: readonly TimelineKeyNode[], b: readonly TimelineKeyNode[]): TimelineKeyNode[] {
  const out: TimelineKeyNode[] = new Array<TimelineKeyNode>(a.length + b.length);
  let i = 0;
  let j = 0;
  let n = 0;
  while (i < a.length && j < b.length) out[n++] = a[i]!.frame < b[j]!.frame ? a[i++]! : b[j++]!;
  while (i < a.length) out[n++] = a[i++]!;
  while (j < b.length) out[n++] = b[j++]!;
  return out;
}

/** The result of moving keys: the new timeline and where the moved keys are now. */
export interface MoveResult {
  timeline: TimelineNode;
  moved: KeyRef[];
}

/**
 * Moves the referenced keys by `delta` frames (clamped so none leaves the timeline), or copies them when `copy` is set (Alt+drag). A
 * key that lands on a key that is not itself moving replaces it. Relative spacing of the moved keys is kept.
 *
 * @example
 * const { timeline, moved } = moveKeys(tl, [{ track: 0, frame: 4 }], 2);
 */
export function moveKeys(tl: TimelineNode, refs: readonly KeyRef[], delta: number, copy = false): MoveResult {
  const list = existingRefs(tl, refs);
  const d = clampDeltaOfExisting(tl, list, delta);
  if (d === 0 || list.length === 0) return { timeline: tl, moved: list };
  const byTrack = new Map<number, number[]>();
  for (const r of list) {
    const frames = byTrack.get(r.track);
    if (frames === undefined) byTrack.set(r.track, [r.frame]);
    else frames.push(r.frame);
  }
  let out = tl;
  const moved: KeyRef[] = [];
  for (const [t, frames] of byTrack) {
    const track = tl.tracks[t]!;
    // `frames` is ascending, so both "is this key moving" and "does a moved key land on it" are a step of a pointer, not a lookup.
    const n = frames.length;
    const carried: TimelineKeyNode[] = [];
    const stay: TimelineKeyNode[] = [];
    let pm = 0;
    let pl = 0;
    for (const k of track.keys) {
      while (pm < n && frames[pm]! < k.frame) pm++;
      while (pl < n && frames[pl]! + d < k.frame) pl++;
      const moving = pm < n && frames[pm] === k.frame;
      const landedOn = pl < n && frames[pl]! + d === k.frame;
      if (moving) carried.push(key(k.frame + d, k.value));
      // A key stays unless it is moving away (not copying) or a moved key lands on it.
      if ((copy || !moving) && !landedOn) stay.push(k);
    }    const keys = mergeByFrame(stay, carried);    out = withTrack(out, t, { ...track, keys });
    for (const f of frames) moved.push({ track: t, frame: f + d });
  }
  return { timeline: out, moved };
}

/**
 * Changes the length, the frame rate or the loop flag. A shorter timeline drops the keys that no longer fit, because a key outside
 * the timeline is an error in the file.
 *
 * @example
 * setTimelineProps(tl, { frames: 8, loop: true });
 */
export function setTimelineProps(tl: TimelineNode, props: { frames?: number; fps?: number; loop?: boolean }): TimelineNode {
  let next = tl;
  if (props.frames !== undefined && Number.isInteger(props.frames) && props.frames >= 1 && props.frames !== tl.frames) {
    const frames = props.frames;
    const tracks = tl.tracks.map((t) => (t.keys.some((k) => k.frame >= frames) ? { ...t, keys: t.keys.filter((k) => k.frame < frames) } : t));
    next = { ...next, frames, tracks };
  }
  if (props.fps !== undefined && Number.isInteger(props.fps) && props.fps >= 1 && props.fps !== next.fps) next = { ...next, fps: props.fps };
  if (props.loop !== undefined && props.loop !== next.loop) next = { ...next, loop: props.loop };
  return next;
}

/**
 * The keys inside a box of tracks and frames, both ends inclusive, for box selection across tracks.
 *
 * @example
 * keysInBox(tl, 0, 2, 4, 9);
 */
export function keysInBox(tl: TimelineNode, track0: number, track1: number, frame0: number, frame1: number): KeyRef[] {
  const t0 = Math.max(0, Math.min(track0, track1));
  const t1 = Math.min(tl.tracks.length - 1, Math.max(track0, track1));
  const f0 = Math.min(frame0, frame1);
  const f1 = Math.max(frame0, frame1);
  const out: KeyRef[] = [];
  for (let t = t0; t <= t1; t++) {
    const keys = tl.tracks[t]!.keys;
    for (let i = indexAtOrBefore(keys, f0 - 1) + 1; i < keys.length && keys[i]!.frame <= f1; i++) out.push({ track: t, frame: keys[i]!.frame });
  }
  return out;
}

/**
 * The frame of the next (`dir` 1) or previous (-1) key of a track after `frame`, or `null`.
 *
 * @example
 * neighborKey(track, 4, 1);
 */
export function neighborKey(track: TimelineTrackNode, frame: number, dir: 1 | -1): number | null {
  const keys = track.keys;
  if (dir > 0) {
    const i = indexAtOrBefore(keys, frame) + 1;
    return i < keys.length ? keys[i]!.frame : null;
  }
  const i = indexAtOrBefore(keys, frame - 1);
  return i >= 0 ? keys[i]!.frame : null;
}

/** The text of a track row: `node > prop`. */
export function trackLabel(t: TimelineTrackNode): string {
  return `${t.node} > ${t.prop}`;
}

/** A name for a new timeline that is not in `taken`: `anim`, `anim_2`, ... (snake_case, as the validator wants). */
export function freshTimelineName(taken: ReadonlySet<string>): string {
  if (!taken.has("anim")) return "anim";
  for (let n = 2; ; n++) if (!taken.has(`anim_${n}`)) return `anim_${n}`;
}

/** A new empty timeline of 12 frames at 8 fps. */
export function newTimeline(name: string): TimelineNode {
  return { kind: "timeline", name, frames: 12, fps: 8, loop: true, tracks: [], span: ZERO_SPAN, comments: [], trailingComments: [] };
}
