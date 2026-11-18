/**
 * Global keyboard shortcuts as a pure mapping from a key event to a command, so the table is testable and a
 * shortcut never fires while the user types in a field.
 */

/** Everything a shortcut can do. */
export type CommandId =
  | "save"
  | "saveAs"
  | "newScript"
  | "open"
  | "undo"
  | "redo"
  | "togglePlay"
  | "stop"
  | "modeDesign"
  | "modeAnimate"
  | "modeCode"
  | "tabClose"
  | "tabReopen"
  | "tabNext"
  | "tabPrev"
  | "tabMoveLeft"
  | "tabMoveRight"
  | "quickOpen"
  | "shortcuts"
  | "side1"
  | "side2"
  | "side3"
  | "side4"
  | "side5"
  | "framePrev"
  | "frameNext"
  | "zoomIn"
  | "zoomOut"
  | "zoomFit"
  | "toolSelect"
  | "toolPencil"
  | "toolEraser"
  | "toolFill"
  | "toolPicker"
  | "toolLine"
  | "toolRect"
  | "toolMarquee"
  | "color0"
  | "color1"
  | "color2"
  | "color3"
  | "color4"
  | "color5"
  | "color6"
  | "color7"
  | "color8"
  | "color9";

/** The tool each plain letter chooses (design: V select, B pencil, E eraser, G fill, I picker, L line, R rectangle, M select pixels). */
const TOOL_COMMANDS: Readonly<Record<string, CommandId>> = { v: "toolSelect", b: "toolPencil", e: "toolEraser", g: "toolFill", i: "toolPicker", l: "toolLine", r: "toolRect", m: "toolMarquee" };

/** Roles whose own keyboard handling uses plain letters (type-to-select in a tree, menus, lists) or digits (sliders). */
const LETTER_ROLES = new Set(["treeitem", "tree", "menuitem", "menuitemcheckbox", "menuitemradio", "menu", "option", "listbox", "tab", "slider", "separator", "textbox", "searchbox", "combobox", "spinbutton", "grid", "gridcell"]);

/** True when a plain letter or digit pressed in this target belongs to the control (type-to-select, a slider), not to a tool shortcut. */
function ownsPlainKeys(target: EventTarget | null | undefined): boolean {
  const el = target as { getAttribute?(n: string): string | null; closest?(s: string): unknown } | null | undefined;
  if (el === null || el === undefined || el.getAttribute === undefined) return false;
  const role = el.getAttribute("role");
  return role !== null && LETTER_ROLES.has(role);
}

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
    if (role === "treeitem" || role === "menuitem" || role === "tab" || role === "separator" || role === "slider" || role === "option" || role === "grid" || role === "gridcell") return true;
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
    if (k === "p" && !e.shiftKey) return "quickOpen";
    return null;
  }
  // Sidebar sections: Alt+Shift+1..5 (Hierarchy, Assets, Scripts, Animations, Data). `code` keeps them layout-independent.
  if (e.altKey && e.shiftKey && !mod) {
    const code = (e as { code?: string }).code ?? "";
    const n = /^Digit([1-5])$/.exec(code)?.[1] ?? (k >= "1" && k <= "5" ? k : null);
    if (n !== null && n !== undefined) return `side${n}` as CommandId;
  }
  // Document tabs. Browsers keep Ctrl+W, Ctrl+Tab and Ctrl+PageUp for their own tabs, so the editor's use Alt.
  if (e.altKey && !mod) {
    if (k === "w" && !e.shiftKey) return "tabClose";
    if (k === "t" && e.shiftKey) return "tabReopen";
    if (k === "PageDown") return e.shiftKey ? "tabMoveRight" : "tabNext";
    if (k === "PageUp") return e.shiftKey ? "tabMoveLeft" : "tabPrev";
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
  if (k === "?") return "shortcuts";
  if (!ownsPlainKeys(e.target) && (k === "," || k === ".")) return k === "," ? "framePrev" : "frameNext";
  if (k === "Escape") return "stop";
  if (!e.shiftKey && !ownsPlainKeys(e.target)) {
    const tool = TOOL_COMMANDS[k];
    if (tool !== undefined) return tool;
    if (k.length === 1 && k >= "0" && k <= "9") return `color${k}` as CommandId;
  }
  return null;
}

/** The commands of Ctrl and `+`, `-`, `0`: they zoom the stage, and only while the stage has the keyboard. */
const STAGE_ZOOM: ReadonlySet<CommandId> = new Set<CommandId>(["zoomIn", "zoomOut", "zoomFit"]);

/**
 * Whether the editor takes this command for the key press, given where it happened. Ctrl and `+`/`-`/`0` zoom the stage when the
 * stage (or something inside it) has focus; everywhere else they are the browser's page zoom and the editor must not cancel
 * them (WCAG 1.4.4: the page has to stay zoomable by keyboard up to 200%).
 *
 * @example
 * takesCommand("zoomIn", document.body); // false: the browser zooms the page
 */
export function takesCommand(cmd: CommandId, target: EventTarget | null | undefined): boolean {
  if (!STAGE_ZOOM.has(cmd)) return true;
  const el = target as { closest?(s: string): unknown } | null | undefined;
  return typeof el?.closest === "function" && el.closest("#stage-panel") !== null;
}

/** Whether Ctrl+Z and Ctrl+Y in this target belong to the field's own text undo (do not take them over). */
export function ownsUndo(target: EventTarget | null | undefined): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  if (el === null || el === undefined || el.tagName === undefined) return false;
  const tag = el.tagName.toUpperCase();
  return tag === "TEXTAREA" || (tag === "INPUT" && !["checkbox", "radio", "button", "range"].includes(((el as unknown as { type?: string }).type ?? "").toLowerCase())) || el.isContentEditable === true;
}
