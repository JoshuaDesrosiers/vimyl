/**
 * Panel sizes and the current mode, persisted per project.
 *
 * The saved text is untrusted (it can be edited, or come from an older version), so `parseLayout` accepts only
 * what it can validate and clamps every size into its limits: any input gives a layout that fits.
 */
import { effect, signal } from "@preact/signals-react";

/** The three modes of the editor. */
export type Mode = "design" | "animate" | "code";

export const MODES: readonly Mode[] = ["design", "animate", "code"];

/** What is persisted. */
export interface LayoutState {
  /** Width of the left panel in px. */
  left: number;
  /** Width of the inspector in px. */
  right: number;
  /** Height of the animate dock in px. */
  dock: number;
  mode: Mode;
}

/** The allowed range of each size, in px. */
export const LIMITS = {
  left: { min: 180, max: 480 },
  right: { min: 240, max: 560 },
  dock: { min: 120, max: 520 },
} as const;

/** The sizes of design-system.md: left 264, inspector 320, dock 248. */
export const DEFAULT_LAYOUT: LayoutState = { left: 264, right: 320, dock: 248, mode: "design" };

/** Clamps a number into `[min, max]`; anything that is not a finite number becomes `fallback`. */
export function clampSize(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, Math.round(v)));
}

/**
 * Reads a layout from saved text, or from an already-parsed value. Unknown keys are ignored, bad values fall back to the defaults.
 *
 * @example
 * parseLayout('{"left":300}'); // { left: 300, right: 320, dock: 248, mode: "design" }
 */
export function parseLayout(raw: unknown): LayoutState {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw);
    } catch {
      v = null;
    }
  }
  const o = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  return {
    left: clampSize(o.left, LIMITS.left.min, LIMITS.left.max, DEFAULT_LAYOUT.left),
    right: clampSize(o.right, LIMITS.right.min, LIMITS.right.max, DEFAULT_LAYOUT.right),
    dock: clampSize(o.dock, LIMITS.dock.min, LIMITS.dock.max, DEFAULT_LAYOUT.dock),
    mode: MODES.includes(o.mode as Mode) ? (o.mode as Mode) : DEFAULT_LAYOUT.mode,
  };
}

/** Where layouts are saved: `localStorage` in a page. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The storage key of a project's layout. */
export function layoutKey(project: string): string {
  return `griddle:layout:${project}`;
}

/** A store that never fails: `localStorage` when it works (it throws in some sandboxes and private modes), memory otherwise. */
export function safeStore(w: { localStorage?: KeyValueStore } = globalThis as { localStorage?: KeyValueStore }): KeyValueStore {
  const mem = new Map<string, string>();
  const fallback: KeyValueStore = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) };
  try {
    const s = w.localStorage;
    if (s === undefined) return fallback;
    s.setItem("griddle:probe", "1");
    return {
      getItem: (k) => {
        try {
          return s.getItem(k);
        } catch {
          return fallback.getItem(k);
        }
      },
      setItem: (k, v) => {
        try {
          s.setItem(k, v);
        } catch {
          fallback.setItem(k, v);
        }
      },
    };
  } catch {
    return fallback;
  }
}

/**
 * The layout of the open project: signals for the sizes and the mode, saved when they change.
 *
 * @example
 * const layout = new Layout(safeStore(), "hud");
 * layout.left.value = 300;
 */
export class Layout {
  readonly left = signal(DEFAULT_LAYOUT.left);
  readonly right = signal(DEFAULT_LAYOUT.right);
  readonly dock = signal(DEFAULT_LAYOUT.dock);
  readonly mode = signal<Mode>(DEFAULT_LAYOUT.mode);
  private project = "";
  private stop: (() => void) | null = null;
  private loading = false;

  constructor(private readonly store: KeyValueStore, project: string) {
    this.load(project);
    this.stop = effect(() => {
      const state: LayoutState = { left: this.left.value, right: this.right.value, dock: this.dock.value, mode: this.mode.value };
      if (!this.loading) this.store.setItem(layoutKey(this.project), JSON.stringify(state));
    });
  }

  /** Switches to the layout saved for `project` (a project was opened). */
  load(project: string): void {
    this.loading = true;
    this.project = project;
    const s = parseLayout(this.store.getItem(layoutKey(project)));
    this.left.value = s.left;
    this.right.value = s.right;
    this.dock.value = s.dock;
    this.mode.value = s.mode;
    this.loading = false;
  }

  /** The current layout as one value. */
  get state(): LayoutState {
    return { left: this.left.peek(), right: this.right.peek(), dock: this.dock.peek(), mode: this.mode.peek() };
  }

  dispose(): void {
    this.stop?.();
    this.stop = null;
  }
}
