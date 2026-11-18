/**
 * Auto-key: with record on in Animate mode, a property edit becomes a key at the playhead instead of a change of the node's own
 * value. The command stack calls `autoKey` on the operations of every new command (not on undo and redo), so a drag on the stage
 * or an edit in the inspector writes one `setKey` per animated property, inside the same undo step.
 *
 * Only edits of a node property that has a timeline form are rewritten (position, size, text, sprite, ...). Everything else
 * (adding nodes, component fields, view model edits) passes through unchanged.
 */
import type { FileNode } from "@griddle/lang";
import type { Op } from "../model/ops";
import { findNode } from "../model/tree";
import { baseValue, fitsKind, keysFor, kindOf } from "./animatable";
import { sameValue, trackIndex, valueAt } from "./timeline-model";

/** Position props whose keys are offsets from the node's own position (mirrors @griddle/core RELATIVE_PROPS). */
const RELATIVE_PROPS: ReadonlySet<string> = new Set(["x", "y"]);

/** What auto-key needs to know. */
export interface AutoKeyContext {
  file: FileNode;
  /** The artboard or prefab whose nodes are edited. */
  owner: string;
  /** The open timeline. */
  timeline: string;
  /** The playhead. */
  frame: number;
}

/**
 * Rewrites the operations of one command. A `setProp` of an animatable property of a node of `ctx.owner` becomes the `setKey` operations
 * that hold the new value at the playhead; the node's own value is left as it was. A key is written for a property when it changed
 * from what the node shows at the playhead, or when the property already has a track (so the animation does not snap back).
 *
 * @example
 * autoKey([{ t: "setProp", node: { owner: "Hud", id: "ghost" }, key: "at", value: { t: "vec", x: 12, y: 40 } }], ctx);
 * // [{ t: "setKey", timeline: "idle_float", node: "ghost", prop: "x", frame: 4, value: { t: "num", v: 12 } }, ...]
 */
export function autoKey(ops: readonly Op[], ctx: AutoKeyContext): readonly Op[] {
  const tl = ctx.file.decls.find((d) => d.kind === "timeline" && d.name === ctx.timeline);
  if (tl === undefined || tl.kind !== "timeline" || ctx.frame < 0 || ctx.frame >= tl.frames) return ops;
  let changed = false;
  const out: Op[] = [];
  for (const op of ops) {
    if (op.t !== "setProp" || op.value === null || op.node.owner !== ctx.owner) {
      out.push(op);
      continue;
    }
    const node = findNode(ctx.file, op.node);
    const keys = node === null ? [] : keysFor(op.key, op.value);
    const mine: Op[] = [];
    if (node !== null) {
      for (const k of keys) {
        const kind = kindOf(node.nodeType, k.prop);
        if (kind === null || !fitsKind(kind, k.value)) continue;
        const at = trackIndex(tl, node.id, k.prop);
        const shown = at >= 0 ? valueAt(tl.tracks[at]!, ctx.frame) : null;
        const own = baseValue(node, k.prop);
        if (RELATIVE_PROPS.has(k.prop) && k.value.t === "num" && own !== null && own.t === "num") {
          // Position keys are offsets from the node's own position (the runtime adds them to wherever the node is).
          const offset = k.value.v - own.v;
          const shownOffset = shown !== null && shown.t === "num" ? shown.v : 0;
          if (at < 0 && offset === shownOffset) continue;
          mine.push({ t: "setKey", timeline: ctx.timeline, node: node.id, prop: k.prop, frame: ctx.frame, value: { t: "num", v: offset } });
          continue;
        }
        const current = shown ?? own;
        // A coordinate that did not move is not keyed, unless the property is already animated.
        if (at < 0 && current !== null && sameValue(current, k.value)) continue;
        mine.push({ t: "setKey", timeline: ctx.timeline, node: node.id, prop: k.prop, frame: ctx.frame, value: k.value });
      }
    }
    if (mine.length === 0) {
      // Not animatable (or unchanged): the edit keeps its normal meaning.
      out.push(op);
      continue;
    }
    changed = true;
    out.push(...mine);
  }
  return changed ? out : ops;
}
