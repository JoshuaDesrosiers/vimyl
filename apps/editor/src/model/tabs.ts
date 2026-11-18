/**
 * The document tabs of the center column, modelled on a code IDE: every artboard, prefab, `.grd` source, script and sprite the
 * user opens is a tab in one strip.
 *
 * - A single click in a list opens a **preview** tab (shown in italics). The next preview replaces it; editing it, double-clicking
 *   it or opening it again for good keeps it.
 * - **Pinned** tabs sit at the left of the strip, in their own segment; closing commands that act on "others" leave them alone.
 * - Closing the active tab activates the most recently used one that is left (not simply the neighbour).
 * - Closed tabs go on a stack that `reopen` takes from.
 *
 * Pure state over signals: no DOM, no project. The editor turns the active tab into project state (`Editor.applyTab`).
 */
import { batch, signal } from "@preact/signals-react";

/** What a tab shows. */
export type TabKind = "artboard" | "prefab" | "source" | "script" | "sprite";

/** What identifies the thing a tab shows: the document it lives in (for scripts, `null`) and its name or path. */
export interface TabTarget {
  kind: TabKind;
  /** Path of the `.grd` document (artboard, prefab, source, sprite), `null` for a script. */
  doc: string | null;
  /** Artboard, prefab or sprite name; the path for a source or a script. */
  name: string;
}

/** One tab. */
export interface DocTab extends TabTarget {
  id: string;
  pinned: boolean;
  preview: boolean;
}

/** The id of the tab of a target. Stable, so a target is never open twice. */
export function tabId(t: TabTarget): string {
  return `${t.kind}:${t.doc ?? ""}:${t.name}`;
}

/** The id attribute of a tab's button (the panels use it for `aria-labelledby`). */
export function tabDomId(id: string): string {
  return `doctab-${id.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}

/** The DOM id of the tab of a code file: a `.grd` source or a script. */
export function codeTabDomId(path: string): string {
  return tabDomId(tabId(/\.grd$/.test(path) ? { kind: "source", doc: path, name: path } : { kind: "script", doc: null, name: path }));
}

/** The label of a tab: the name, without the folder of a script. */
export function tabLabel(t: TabTarget): string {
  if (t.kind === "script" || t.kind === "source") return t.name.replace(/^.*\//, "");
  return t.name;
}

/** What `snapshot` saves and `restore` takes back. */
export interface TabsState {
  tabs: DocTab[];
  active: string | null;
}

/** The most closed tabs `reopen` remembers. */
const CLOSED_MAX = 20;

/**
 * The open tabs, the active one and their recent-use order.
 *
 * @example
 * const tabs = new Tabs();
 * tabs.open({ kind: "artboard", doc: "hud.grd", name: "Hud" });
 * tabs.open({ kind: "script", doc: null, name: "scripts/bounce.ts" }, { preview: true });
 */
export class Tabs {
  readonly list = signal<readonly DocTab[]>([]);
  readonly active = signal<string | null>(null);
  /** Ids, most recently active first. */
  private mru: string[] = [];
  private closed: DocTab[] = [];

  /** The tab with this id. */
  get(id: string | null): DocTab | null {
    return id === null ? null : (this.list.peek().find((t) => t.id === id) ?? null);
  }

  /** The active tab. */
  current(): DocTab | null {
    return this.get(this.active.peek());
  }

  /** Ids in recent-use order (most recent first), every open tab once. */
  recent(): string[] {
    const open = new Set(this.list.peek().map((t) => t.id));
    const seen = this.mru.filter((id) => open.has(id));
    for (const t of this.list.peek()) if (!seen.includes(t.id)) seen.push(t.id);
    return seen;
  }

  /**
   * Opens a target and makes it active. An open target is only activated (and kept, unless this is a preview). A new preview
   * takes the place of the previous preview tab; a new kept tab goes right after the active one.
   */
  open(target: TabTarget, opts: { preview?: boolean } = {}): DocTab {
    const id = tabId(target);
    const list = this.list.peek();
    const existing = list.find((t) => t.id === id);
    if (existing !== undefined) {
      if (opts.preview !== true && existing.preview) this.keep(id);
      this.activate(id);
      return this.get(id)!;
    }
    const tab: DocTab = { ...target, id, pinned: false, preview: opts.preview === true };
    const next = list.slice();
    const previewAt = opts.preview === true ? next.findIndex((t) => t.preview) : -1;
    if (previewAt >= 0) next[previewAt] = tab;
    else {
      const at = next.findIndex((t) => t.id === this.active.peek());
      next.splice(at < 0 ? next.length : at + 1, 0, tab);
    }
    batch(() => {
      this.list.value = sortPinned(next);
      this.activate(id);
    });
    return tab;
  }

  /** Makes a preview tab a kept one (it was edited or double-clicked). */
  keep(id: string): void {
    const t = this.get(id);
    if (t === null || !t.preview) return;
    this.list.value = this.list.peek().map((x) => (x.id === id ? { ...x, preview: false } : x));
  }

  /** Makes a tab active. */
  activate(id: string): void {
    if (this.get(id) === null) return;
    this.mru = [id, ...this.mru.filter((x) => x !== id)];
    if (this.active.peek() !== id) this.active.value = id;
  }

  /** Pins or unpins a tab. Pinned tabs move to the end of the pinned segment; a pinned tab is never a preview. */
  pin(id: string, on: boolean): void {
    const list = this.list.peek();
    const t = list.find((x) => x.id === id);
    if (t === undefined || t.pinned === on) return;
    const rest = list.filter((x) => x.id !== id);
    const changed = { ...t, pinned: on, preview: false };
    const pinnedCount = rest.filter((x) => x.pinned).length;
    rest.splice(pinnedCount, 0, changed);
    this.list.value = rest;
  }

  /** Moves a tab to `index` of the strip, staying inside its segment (pinned or not). */
  move(id: string, index: number): void {
    const list = this.list.peek();
    const from = list.findIndex((t) => t.id === id);
    if (from < 0) return;
    const t = list[from]!;
    const rest = list.filter((x) => x.id !== id);
    const pinnedCount = rest.filter((x) => x.pinned).length;
    const lo = t.pinned ? 0 : pinnedCount;
    const hi = t.pinned ? pinnedCount : rest.length;
    const to = Math.min(hi, Math.max(lo, index));
    rest.splice(to, 0, t);
    if (rest.some((x, i) => x !== list[i])) this.list.value = rest;
  }

  /** Closes tabs. When the active one goes, the most recently used tab left becomes active (or none). Returns the ids closed. */
  closeWhere(pred: (t: DocTab, index: number) => boolean): string[] {
    const list = this.list.peek();
    const gone = list.filter(pred);
    if (gone.length === 0) return [];
    const ids = new Set(gone.map((t) => t.id));
    const left = list.filter((t) => !ids.has(t.id));
    for (const t of gone) this.closed.push(t);
    if (this.closed.length > CLOSED_MAX) this.closed.splice(0, this.closed.length - CLOSED_MAX);
    batch(() => {
      this.list.value = left;
      this.mru = this.mru.filter((x) => !ids.has(x));
      const act = this.active.peek();
      if (act !== null && ids.has(act)) {
        const next = this.recent()[0] ?? null;
        if (next !== null) this.activate(next);
        else this.active.value = null;
      }
    });
    return [...ids];
  }

  close(id: string): void {
    this.closeWhere((t) => t.id === id);
  }

  /** Closes every unpinned tab except `id`. */
  closeOthers(id: string): void {
    this.closeWhere((t) => t.id !== id && !t.pinned);
  }

  /** Closes the unpinned tabs to the right of `id`. */
  closeRight(id: string): void {
    const at = this.list.peek().findIndex((t) => t.id === id);
    if (at >= 0) this.closeWhere((t, i) => i > at && !t.pinned);
  }

  /** Closes every unpinned tab. */
  closeAll(): void {
    this.closeWhere((t) => !t.pinned);
  }

  /** Opens the most recently closed tab again (as it was, pinned or not). Returns it, or `null` when nothing was closed. */
  reopen(): DocTab | null {
    const t = this.closed.pop();
    if (t === undefined) return null;
    const opened = this.open(t);
    if (t.pinned) this.pin(opened.id, true);
    return this.get(opened.id);
  }

  /** The tab `step` places from the active one in strip order, wrapping. */
  neighbour(step: number): DocTab | null {
    const list = this.list.peek();
    if (list.length === 0) return null;
    const at = Math.max(0, list.findIndex((t) => t.id === this.active.peek()));
    return list[(((at + step) % list.length) + list.length) % list.length]!;
  }

  /** Renames the target of open tabs (an artboard or a script was renamed). */
  retarget(from: TabTarget, to: TabTarget): void {
    const fromId = tabId(from);
    const toId = tabId(to);
    if (this.get(fromId) === null) return;
    batch(() => {
      this.list.value = this.list.peek().map((t) => (t.id === fromId ? { ...t, ...to, id: toId } : t));
      this.mru = this.mru.map((x) => (x === fromId ? toId : x));
      if (this.active.peek() === fromId) this.active.value = toId;
    });
  }

  /** Closes the tabs whose target no longer exists. They do not go on the reopen stack. */
  prune(exists: (t: DocTab) => boolean): void {
    const before = this.closed.length;
    this.closeWhere((t) => !exists(t));
    this.closed.length = Math.min(this.closed.length, before);
  }

  /** The state to persist. */
  snapshot(): TabsState {
    return { tabs: this.list.peek().map((t) => ({ ...t })), active: this.active.peek() };
  }

  /** Replaces everything with a saved state (unknown or malformed entries are dropped). */
  restore(s: TabsState): void {
    const tabs = sortPinned(s.tabs.filter(isTab).map((t) => ({ ...t, id: tabId(t) })));
    batch(() => {
      this.list.value = tabs;
      this.mru = [];
      this.closed = [];
      const act = tabs.find((t) => t.id === s.active) ?? tabs[0] ?? null;
      this.active.value = null;
      if (act !== null) this.activate(act.id);
    });
  }
}

const KINDS: readonly string[] = ["artboard", "prefab", "source", "script", "sprite"];

function isTab(x: unknown): x is DocTab {
  const t = x as Partial<DocTab> | null;
  return t !== null && typeof t === "object" && KINDS.includes(t.kind as string) && (t.doc === null || typeof t.doc === "string") && typeof t.name === "string" && typeof t.pinned === "boolean" && typeof t.preview === "boolean";
}

/** Pinned tabs first, the order inside each segment kept. */
function sortPinned(list: readonly DocTab[]): DocTab[] {
  return [...list.filter((t) => t.pinned), ...list.filter((t) => !t.pinned)];
}
