/**
 * Global keyboard shortcuts as a pure mapping from a key event to a command, so the table is testable and a
 * shortcut never fires while the user types in a field.
 */

/** Everything a shortcut can do. */
export type CommandId =
  | "save"
  | "saveAs"
  | "open"
  | "undo"
  | "redo"
  | "togglePlay"
  | "stop"
  | "modeDesign"
  | "modeAnimate"
  | "modeCode"
  | "zoomIn"
  | "zoomOut"
  | "zoomFit";

/** The fields of a keyboard event the mapping reads. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target?: EventTarget | null;
}

/** True when the key press is going to a control that uses it itself (a text field, a select, a button for Space, a menu). */
export function isInteractiveTarget(target: EventTarget | null | undefined, key: string): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean; getAttribute?(n: string): string | null; closest?(s: string): unknown } | null | undefined;
  if (el === null || el === undefined || el.tagName === undefined) return false;
  const tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !["checkbox", "radio", "button", "range"].includes(((el as unknown as { type?: string }).type ?? "").toLowerCase()) || key === " ";
  if (el.isContentEditable === true) return true;
  if (key === " " || key === "Enter") {
    if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return true;
    const role = el.getAttribute?.("role");
    if (role === "treeitem" || role === "menuitem" || role === "tab" || role === "separator" || role === "slider" || role === "option") return true;
  }
  return false;
}

/**
 * The command a key press means, or `null`. Ctrl and Cmd are the same. Shortcuts that need no modifier
 * (Space, Escape) are ignored when the focused control uses the key itself.
 *
 * @example
 * shortcutFor({ key: "z", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false }); // "redo"
 */
export function shortcutFor(e: KeyLike): CommandId | null {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && !e.altKey) {
    if (k === "s") return e.shiftKey ? "saveAs" : "save";
    if (k === "o") return "open";
    if (k === "z") return e.shiftKey ? "redo" : "undo";
    if (k === "y") return "redo";
    if (k === "=" || k === "+") return "zoomIn";
    if (k === "-") return "zoomOut";
    if (k === "0") return "zoomFit";
    return null;
  }
  if (e.altKey && !mod && !e.shiftKey) {
    if (k === "1") return "modeDesign";
    if (k === "2") return "modeAnimate";
    if (k === "3") return "modeCode";
    return null;
  }
  if (mod || e.altKey) return null;
  if (isInteractiveTarget(e.target, e.key)) return null;
  if (k === " ") return "togglePlay";
  if (k === "Escape") return "stop";
  return null;
}

/** Whether Ctrl+Z and Ctrl+Y in this target belong to the field's own text undo (do not take them over). */
export function ownsUndo(target: EventTarget | null | undefined): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  if (el === null || el === undefined || el.tagName === undefined) return false;
  const tag = el.tagName.toUpperCase();
  return tag === "TEXTAREA" || (tag === "INPUT" && !["checkbox", "radio", "button", "range"].includes(((el as unknown as { type?: string }).type ?? "").toLowerCase())) || el.isContentEditable === true;
}
