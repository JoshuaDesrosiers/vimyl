/**
 * The timeline operations of the command stack (`addTrack`, `setKey`, `moveKeys`, `deleteKeys`, `setTimelineProps`, `removeTrack`
 * and `replaceTimeline`, their inverse). Each finds the timeline by name and applies a pure edit of `timeline-model.ts`; its inverse is
 * `replaceTimeline` with the timeline as it was, so undo restores it exactly.
 *
 * They are registered with `registerOps` when this module loads. The animate dock imports it, so the editor's first load does not carry
 * them: nothing but the dock makes these operations.
 */
import type { FileNode, TimelineNode } from "@griddle/lang";
import { registerOps, type OpResult } from "../model/ops";
import { withDecl } from "../model/tree";
import { addTrack, deleteKeys, moveKeys, removeTrack, setKey, setTimelineProps, trackIndex } from "./timeline-model";

/** Applies `edit` to the timeline called `name`. Null when there is no such timeline or the edit changed nothing. */
function editTimeline(file: FileNode, name: string, edit: (tl: TimelineNode) => TimelineNode): OpResult | null {
  const at = file.decls.findIndex((d) => d.kind === "timeline" && d.name === name);
  const old = file.decls[at];
  if (old === undefined || old.kind !== "timeline") return null;
  const next = edit(old);
  if (next === old) return null;
  return { file: withDecl(file, at, next), inverse: { t: "replaceTimeline", name: next.name, value: old } };
}

registerOps({
  addTrack: (file, op) => editTimeline(file, op.timeline, (tl) => addTrack(tl, op.node, op.prop)),
  removeTrack: (file, op) => editTimeline(file, op.timeline, (tl) => removeTrack(tl, trackIndex(tl, op.node, op.prop))),
  setKey: (file, op) => editTimeline(file, op.timeline, (tl) => setKey(tl, op.node, op.prop, op.frame, op.value)),
  moveKeys: (file, op) => editTimeline(file, op.timeline, (tl) => moveKeys(tl, op.refs, op.delta, op.copy === true).timeline),
  deleteKeys: (file, op) => editTimeline(file, op.timeline, (tl) => deleteKeys(tl, op.refs)),
  setTimelineProps: (file, op) => {
    const props: { frames?: number; fps?: number; loop?: boolean } = {};
    if (op.frames !== undefined) props.frames = op.frames;
    if (op.fps !== undefined) props.fps = op.fps;
    if (op.loop !== undefined) props.loop = op.loop;
    return editTimeline(file, op.timeline, (tl) => setTimelineProps(tl, props));
  },
  replaceTimeline: (file, op) => editTimeline(file, op.name, () => op.value),
});