/**
 * Keyboard logic of the WAI-ARIA tree pattern, as pure functions over the flat list of visible rows.
 * `Tree` (the component) only turns key events into calls of these functions and applies the result.
 */

/** One visible row of a tree. */
export interface NavRow {
  id: string;
  /** Zero-based depth (aria-level is depth + 1). */
  depth: number;
  /** True when the row can be expanded or collapsed. */
  expandable: boolean;
  expanded: boolean;
  /** The text type-to-select matches against. */
  label: string;
}

/** What a key does. `focus` moves roving focus, `toggle` expands or collapses, `activate` is Enter or Space. */
export type NavAction =
  | { kind: "focus"; id: string; extend: boolean }
  | { kind: "toggle"; id: string; expand: boolean }
  | { kind: "activate"; id: string }
  | { kind: "selectAll" }
  | { kind: "none" };

const NONE: NavAction = { kind: "none" };

/** Index of the parent row of `rows[i]`: the closest earlier row with a smaller depth, or -1. */
export function parentIndex(rows: readonly NavRow[], i: number): number {
  const depth = rows[i]?.depth ?? 0;
  for (let j = i - 1; j >= 0; j--) if (rows[j]!.depth < depth) return j;
  return -1;
}

/**
 * The action for a navigation key (`ArrowDown`, `ArrowUp`, `ArrowRight`, `ArrowLeft`, `Home`, `End`, `Enter`, ` `, `*`).
 *
 * - Down / Up: next / previous visible row (Shift extends the selection).
 * - Right: expand a collapsed row, else go to its first child. Left: collapse an expanded row, else go to its parent.
 * - Home / End: first / last row. `*`: expand every sibling of the row.
 *
 * @example
 * treeKey(rows, 0, "ArrowDown", false); // { kind: "focus", id: rows[1].id, extend: false }
 */
export function treeKey(rows: readonly NavRow[], at: number, key: string, shift: boolean, ctrl = false): NavAction {
  const row = rows[at];
  if (row === undefined) return rows.length > 0 && (key === "ArrowDown" || key === "Home") ? { kind: "focus", id: rows[0]!.id, extend: false } : NONE;
  switch (key) {
    case "ArrowDown":
      return at + 1 < rows.length ? { kind: "focus", id: rows[at + 1]!.id, extend: shift } : NONE;
    case "ArrowUp":
      return at > 0 ? { kind: "focus", id: rows[at - 1]!.id, extend: shift } : NONE;
    case "Home":
      return { kind: "focus", id: rows[0]!.id, extend: shift };
    case "End":
      return { kind: "focus", id: rows[rows.length - 1]!.id, extend: shift };
    case "ArrowRight":
      if (row.expandable && !row.expanded) return { kind: "toggle", id: row.id, expand: true };
      if (row.expandable && row.expanded && rows[at + 1] !== undefined && rows[at + 1]!.depth > row.depth) return { kind: "focus", id: rows[at + 1]!.id, extend: false };
      return NONE;
    case "ArrowLeft": {
      if (row.expandable && row.expanded) return { kind: "toggle", id: row.id, expand: false };
      const p = parentIndex(rows, at);
      return p >= 0 ? { kind: "focus", id: rows[p]!.id, extend: false } : NONE;
    }
    case "Enter":
    case " ":
      return { kind: "activate", id: row.id };
    case "a":
    case "A":
      return ctrl ? { kind: "selectAll" } : NONE;
    default:
      return NONE;
  }
}

/** Ids of the collapsed siblings of `rows[at]` (the `*` key expands all of them). */
export function siblingsToExpand(rows: readonly NavRow[], at: number): string[] {
  const row = rows[at];
  if (row === undefined) return [];
  const out: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.depth === row.depth && r.expandable && !r.expanded && parentIndex(rows, i) === parentIndex(rows, at)) out.push(r.id);
  }
  return out;
}

/** The type-to-select buffer: characters typed within `timeoutMs` of each other form one search string. */
export class Typeahead {
  private buffer = "";
  private last = -Infinity;

  constructor(private readonly timeoutMs = 700) {}

  /**
   * Adds a typed character and returns the index of the row to focus, or -1. A repeated single letter cycles through
   * the rows starting with it. The search starts at the row after `from` so repeated presses move on.
   *
   * @example
   * const t = new Typeahead();
   * t.type("h", 0, labels, 0); // index of the first label starting with "h" after row 0
   */
  type(ch: string, from: number, labels: readonly string[], now: number): number {
    if (now - this.last > this.timeoutMs) this.buffer = "";
    this.last = now;
    this.buffer += ch.toLowerCase();
    const cycling = this.buffer.length > 1 && [...this.buffer].every((c) => c === this.buffer[0]);
    const needle = cycling ? this.buffer[0]! : this.buffer;
    const start = cycling || this.buffer.length === 1 ? from + 1 : from;
    const n = labels.length;
    for (let k = 0; k < n; k++) {
      const i = (((start + k) % n) + n) % n;
      if (labels[i]!.toLowerCase().startsWith(needle)) return i;
    }
    return -1;
  }

  reset(): void {
    this.buffer = "";
    this.last = -Infinity;
  }
}

/** True for a key press that should feed type-to-select: one printable character with no Ctrl, Alt or Meta. */
export function isTypeaheadKey(e: { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): boolean {
  return e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey && !e.metaKey;
}

/** The slice of rows a virtualized list renders: `[start, end)`, with `overscan` extra rows on each side. */
export function virtualWindow(total: number, rowHeight: number, scrollTop: number, viewport: number, overscan = 6): { start: number; end: number } {
  if (total <= 0) return { start: 0, end: 0 };
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight);
  const visible = Math.ceil(viewport / rowHeight);
  const start = Math.max(0, first - overscan);
  const end = Math.min(total, first + visible + overscan);
  return { start: Math.min(start, total), end: Math.max(end, Math.min(start, total)) };
}

/** Scroll offset that brings row `index` fully into a viewport, or the current offset when it is already visible. */
export function scrollToRow(index: number, rowHeight: number, scrollTop: number, viewport: number): number {
  const top = index * rowHeight;
  if (top < scrollTop) return top;
  if (top + rowHeight > scrollTop + viewport) return top + rowHeight - viewport;
  return scrollTop;
}
