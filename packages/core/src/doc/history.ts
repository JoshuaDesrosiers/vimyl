import type { EditorState, Step } from "./model";
import { clone, draft, find, okStep } from "./model";

/** Most undo entries kept. */
export const UNDO_CAP = 80;

/** Saves the current screens on the undo stack and clears redo. Mutates the working state `s`. Call it before changing anything. */
export function pushUndo(s: EditorState, prev?: EditorState["doc"]["screens"]): void {
  s.undo.push(prev ?? clone(s.doc.screens));
  if (s.undo.length > UNDO_CAP) s.undo.shift();
  s.redo = [];
}

const keepSel = (s: EditorState): void => {
  if (s.sel && !find(s.doc, s.sel)) s.sel = null;
  s.multi = s.multi.filter((id) => find(s.doc, id));
  if (!s.sel) s.sel = s.doc.screens[0]?.root.id ?? null;
};

/** Steps back one change. Does nothing when there is nothing to undo. */
export function undo(state: EditorState): Step {
  const prev = state.undo[state.undo.length - 1];
  if (!prev) return okStep(state);
  const s = draft(state);
  s.undo.pop();
  s.redo.push(clone(s.doc.screens));
  s.doc.screens = clone(prev);
  keepSel(s);
  return okStep(s);
}

/** Steps forward again after an undo. */
export function redo(state: EditorState): Step {
  const next = state.redo[state.redo.length - 1];
  if (!next) return okStep(state);
  const s = draft(state);
  s.redo.pop();
  s.undo.push(clone(s.doc.screens));
  s.doc.screens = clone(next);
  keepSel(s);
  return okStep(s);
}
