/**
 * Player settings: reduced motion, game speed, high contrast, hold-to-toggle, pause on blur and remapped input.
 *
 * `A11ySettings` is `player.settings`. It is a small observable store (`subscribe` tells you which setting changed) that
 * saves itself under `griddle:<gameId>:settings` in `localStorage`. Storage can be missing, full, blocked by the
 * browser's privacy mode, or (in a sandboxed iframe) throw just from being looked at, so every access is guarded: a game
 * whose storage fails keeps working with its settings in memory (`storageFailed` says so). What comes back from storage is
 * untrusted text, so it is parsed and every value is checked and clamped before it is used.
 */
import { DEFAULT_ACTIONS, DEFAULT_AXES, type ActionBinding, type AxisBinding, type InputState } from "@griddle/core";
import { ReducedMotion, type MotionSetting } from "@griddle/fx";

/** The part of `Storage` the settings use. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Slowest and fastest game speed. */
export const GAME_SPEED_MIN = 0.5;
export const GAME_SPEED_MAX = 1;

/** The settings as stored. */
export type SettingsData = {
  reducedMotion: MotionSetting;
  /** 0.5 to 1. Scales the scene clock. */
  gameSpeed: number;
  /** Swap to the generated high-contrast palette. */
  highContrast: boolean;
  /** Movement keys and the actions in `toggleActions` latch: press once to hold, press again to let go. */
  holdToToggle: boolean;
  /** Pause when the window loses focus or the page is hidden. */
  pauseOnBlur: boolean;
  /** Actions that latch under `holdToToggle` (movement always does). */
  toggleActions: string[];
  /** Remapped actions by name. Only the ones that differ from the game's defaults are stored. */
  actions: Record<string, ActionBinding>;
  /** Remapped axes. */
  axes: Partial<Record<"x" | "y", AxisBinding>>;
};

/** The name of a setting, as `subscribe` reports it. */
export type SettingKey = keyof SettingsData;

/** What a fresh player has. */
export const DEFAULT_SETTINGS: Readonly<SettingsData> = {
  reducedMotion: "auto",
  gameSpeed: 1,
  highContrast: false,
  holdToToggle: false,
  pauseOnBlur: true,
  toggleActions: [],
  actions: {},
  axes: {},
};

const MAX_LIST = 8;
const MAX_NAME = 40;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function strings(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > MAX_LIST) return null;
  const out: string[] = [];
  for (const s of v) {
    if (typeof s !== "string" || s.length === 0 || s.length > MAX_NAME) return null;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

function ints(v: unknown, max: number): number[] | null {
  if (!Array.isArray(v) || v.length > MAX_LIST) return null;
  const out: number[] = [];
  for (const n of v) {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > max) return null;
    if (!out.includes(n)) out.push(n);
  }
  return out;
}

/**
 * Checks an action binding that came from outside. Returns a clean copy, or `null` when it is not a binding or binds nothing.
 *
 * @example
 * sanitizeBinding({ keys: ["KeyX"], buttons: [1] }); // { keys: ["KeyX"], buttons: [1] }
 * sanitizeBinding({ keys: "KeyX" }); // null
 */
export function sanitizeBinding(v: unknown): ActionBinding | null {
  if (!isObject(v)) return null;
  const out: { keys?: string[]; buttons?: number[]; pointer?: number[] } = {};
  if (v.keys !== undefined) {
    const k = strings(v.keys);
    if (k === null) return null;
    if (k.length > 0) out.keys = k;
  }
  if (v.buttons !== undefined) {
    const b = ints(v.buttons, 31);
    if (b === null) return null;
    if (b.length > 0) out.buttons = b;
  }
  if (v.pointer !== undefined) {
    const p = ints(v.pointer, 7);
    if (p === null) return null;
    if (p.length > 0) out.pointer = p;
  }
  return out.keys === undefined && out.buttons === undefined && out.pointer === undefined ? null : out;
}

/** Checks an axis binding that came from outside, in the same way. */
export function sanitizeAxis(v: unknown): AxisBinding | null {
  if (!isObject(v)) return null;
  const neg = strings(v.neg);
  const pos = strings(v.pos);
  const dpad = ints(v.dpad, 31);
  const stick = typeof v.stick === "number" && Number.isInteger(v.stick) && v.stick >= 0 && v.stick <= 7 ? v.stick : null;
  if (neg === null || pos === null || dpad === null || dpad.length !== 2 || stick === null) return null;
  return { neg, pos, stick, dpad: [dpad[0]!, dpad[1]!] };
}

/** `localStorage`, or `null` when there is none or merely looking at it throws (sandboxed iframes, blocked storage). */
export function defaultStorage(): StorageLike | null {
  try {
    const s = (globalThis as { localStorage?: StorageLike }).localStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

/**
 * The player's settings.
 *
 * @example
 * const settings = new A11ySettings({ gameId: "ghost-hud" });
 * settings.gameSpeed = 0.75;
 * settings.remap("jump", { keys: ["KeyX"], buttons: [1] });
 * settings.applyTo(scene.input);
 */
export class A11ySettings {
  /** `griddle:<gameId>:settings`. */
  readonly storageKey: string;
  /** The reduced-motion watcher the settings drive. Share it with `@griddle/fx` (`fxOf(scene).motion = settings.motion`). */
  readonly motion: ReducedMotion;
  /** True once a save or load failed: the settings live in memory only. */
  storageFailed = false;

  readonly #storage: StorageLike | null;
  readonly #defaults: Readonly<Record<string, ActionBinding>>;
  readonly #listeners: ((key: SettingKey) => void)[] = [];
  #gameSpeed = 1;
  #highContrast = false;
  #holdToToggle = false;
  #pauseOnBlur = true;
  #toggleActions: string[] = [];
  readonly #actions = new Map<string, ActionBinding>();
  readonly #axes: Partial<Record<"x" | "y", AxisBinding>> = {};

  constructor(options: {
    gameId: string;
    /** Where to save. Default: `localStorage` when it is usable. `null` keeps the settings in memory. */
    storage?: StorageLike | null;
    motion?: ReducedMotion;
    /** The game's action table, for `bindingOf` and conflict checks. Default: the engine's. */
    defaults?: Readonly<Record<string, ActionBinding>>;
  }) {
    this.storageKey = `griddle:${options.gameId}:settings`;
    this.#storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.motion = options.motion ?? new ReducedMotion();
    this.#defaults = options.defaults ?? DEFAULT_ACTIONS;
    this.load();
  }

  // ------------------------------------------------------------------ simple settings

  /** `auto` follows the system, `on` and `off` override it. Read by every effect that shakes, blinks or flashes. */
  get reducedMotion(): MotionSetting {
    return this.motion.setting;
  }
  set reducedMotion(v: MotionSetting) {
    if (v !== "auto" && v !== "on" && v !== "off") return;
    if (v === this.motion.setting) return;
    this.motion.setting = v;
    this.#changed("reducedMotion");
  }

  /** Game speed from 0.5 to 1. */
  get gameSpeed(): number {
    return this.#gameSpeed;
  }
  set gameSpeed(v: number) {
    if (typeof v !== "number" || Number.isNaN(v)) return;
    const c = Math.min(GAME_SPEED_MAX, Math.max(GAME_SPEED_MIN, v));
    if (c === this.#gameSpeed) return;
    this.#gameSpeed = c;
    this.#changed("gameSpeed");
  }

  /** Whether the generated high-contrast palette is on. */
  get highContrast(): boolean {
    return this.#highContrast;
  }
  set highContrast(v: boolean) {
    if (v === this.#highContrast) return;
    this.#highContrast = v === true;
    this.#changed("highContrast");
  }

  /** Whether movement (and `toggleActions`) latch instead of needing to be held. */
  get holdToToggle(): boolean {
    return this.#holdToToggle;
  }
  set holdToToggle(v: boolean) {
    if (v === this.#holdToToggle) return;
    this.#holdToToggle = v === true;
    this.#changed("holdToToggle");
  }

  /** Whether the game pauses when the window loses focus or the page is hidden. */
  get pauseOnBlur(): boolean {
    return this.#pauseOnBlur;
  }
  set pauseOnBlur(v: boolean) {
    if (v === this.#pauseOnBlur) return;
    this.#pauseOnBlur = v === true;
    this.#changed("pauseOnBlur");
  }

  /** The actions that latch under `holdToToggle`. */
  get toggleActions(): readonly string[] {
    return this.#toggleActions;
  }
  set toggleActions(names: readonly string[]) {
    const clean = strings([...names]);
    if (clean === null || (clean.length === this.#toggleActions.length && clean.every((n, i) => n === this.#toggleActions[i]))) return;
    this.#toggleActions = clean;
    this.#changed("toggleActions");
  }

  // ------------------------------------------------------------------ remapping

  /**
   * The binding an action has now: the remapped one, else the game's default, else `undefined`.
   *
   * @example
   * settings.bindingOf("jump")?.keys; // ["Space", "ArrowUp", "KeyW"]
   */
  bindingOf(action: string): ActionBinding | undefined {
    return this.#actions.get(action) ?? this.#defaults[action];
  }

  /** The binding an axis has now. */
  axisOf(axis: "x" | "y"): AxisBinding {
    return this.#axes[axis] ?? DEFAULT_AXES[axis];
  }

  /** True when `action` has been remapped. */
  isRemapped(action: string): boolean {
    return this.#actions.has(action);
  }

  /**
   * Remaps an action. An invalid binding is refused (returns false). Actions that already use one of the new keys or buttons
   * keep them: the caller decides what a conflict means (see {@link conflicts}).
   *
   * @example
   * settings.remap("jump", { keys: ["KeyX"] });
   */
  remap(action: string, binding: ActionBinding): boolean {
    const clean = sanitizeBinding(binding);
    if (clean === null || action.length === 0 || action.length > MAX_NAME) return false;
    this.#actions.set(action, clean);
    this.#changed("actions");
    return true;
  }

  /** Puts an action back to the game's default. */
  resetAction(action: string): void {
    if (this.#actions.delete(action)) this.#changed("actions");
  }

  /** Remaps the keys, stick or D-pad of an axis; fields not given keep their value. */
  remapAxis(axis: "x" | "y", binding: Partial<AxisBinding>): boolean {
    const clean = sanitizeAxis({ ...this.axisOf(axis), ...binding });
    if (clean === null) return false;
    this.#axes[axis] = clean;
    this.#changed("axes");
    return true;
  }

  /** Puts an axis back to the default. */
  resetAxis(axis: "x" | "y"): void {
    if (this.#axes[axis] === undefined) return;
    delete this.#axes[axis];
    this.#changed("axes");
  }

  /**
   * The other actions (and axes, as `axis:x` and `axis:y`) that already use a key, button or pointer button of `binding`.
   *
   * @example
   * settings.conflicts("action", { keys: ["Space"] }); // ["jump"]
   */
  conflicts(action: string, binding: ActionBinding): string[] {
    const out: string[] = [];
    const names = new Set<string>([...Object.keys(this.#defaults), ...this.#actions.keys()]);
    const shares = (a: ActionBinding | undefined): boolean =>
      a !== undefined &&
      ((a.keys ?? []).some((k) => binding.keys?.includes(k)) ||
        (a.buttons ?? []).some((b) => binding.buttons?.includes(b)) ||
        (a.pointer ?? []).some((p) => binding.pointer?.includes(p)));
    for (const n of names) if (n !== action && shares(this.bindingOf(n))) out.push(n);
    for (const axis of ["x", "y"] as const) {
      const a = this.axisOf(axis);
      if ([...a.neg, ...a.pos].some((k) => binding.keys?.includes(k)) || a.dpad.some((b) => binding.buttons?.includes(b))) out.push(`axis:${axis}`);
    }
    return out;
  }

  /**
   * Binds every remapped action and axis on an input state. Call it after loading and after every `actions` or `axes` change
   * (`attachA11y` does).
   *
   * @example
   * settings.applyTo(scene.input);
   */
  applyTo(input: InputState): void {
    for (const [name, binding] of this.#actions) input.bind(name, binding);
    for (const axis of ["x", "y"] as const) input.bindAxis(axis, this.axisOf(axis));
  }

  // ------------------------------------------------------------------ store

  /**
   * Calls `fn` with the name of each setting that changes. Returns the function that stops it.
   *
   * @example
   * const stop = settings.subscribe((key) => { if (key === "gameSpeed") scene.time.scale = settings.gameSpeed; });
   */
  subscribe(fn: (key: SettingKey) => void): () => void {
    this.#listeners.push(fn);
    return () => {
      const i = this.#listeners.indexOf(fn);
      if (i >= 0) this.#listeners.splice(i, 1);
    };
  }

  /** The settings as plain data. */
  toJSON(): SettingsData {
    return {
      reducedMotion: this.reducedMotion,
      gameSpeed: this.#gameSpeed,
      highContrast: this.#highContrast,
      holdToToggle: this.#holdToToggle,
      pauseOnBlur: this.#pauseOnBlur,
      toggleActions: [...this.#toggleActions],
      actions: Object.fromEntries(this.#actions),
      axes: { ...this.#axes },
    };
  }

  /** Puts every setting back to its default. */
  reset(): void {
    this.#apply(DEFAULT_SETTINGS, true);
  }

  /**
   * Reads the settings from storage. Never throws: a missing, unreadable or corrupt entry leaves the defaults, and a
   * partly valid one keeps the valid parts. Returns true when something was read.
   */
  load(): boolean {
    const storage = this.#storage;
    if (storage === null) return false;
    let raw: string | null;
    try {
      raw = storage.getItem(this.storageKey);
    } catch {
      this.storageFailed = true;
      return false;
    }
    if (raw === null) return false;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return false;
    }
    if (!isObject(parsed)) return false;
    this.#apply(parsed, false);
    return true;
  }

  /** Writes the settings to storage. Returns false (and sets `storageFailed`) when that is not possible. */
  save(): boolean {
    const storage = this.#storage;
    if (storage === null) return false;
    try {
      storage.setItem(this.storageKey, JSON.stringify(this.toJSON()));
      return true;
    } catch {
      this.storageFailed = true;
      return false;
    }
  }

  #changed(key: SettingKey): void {
    this.save();
    for (let i = 0; i < this.#listeners.length; i++) this.#listeners[i]!(key);
  }

  /** Takes the valid parts of `data`. With `notify`, tells subscribers about every setting that moved. */
  #apply(data: Readonly<Record<string, unknown>>, notify: boolean): void {
    const before = this.toJSON();
    const m = data.reducedMotion;
    this.motion.setting = m === "on" || m === "off" || m === "auto" ? m : "auto";
    const g = data.gameSpeed;
    this.#gameSpeed = typeof g === "number" && !Number.isNaN(g) ? Math.min(GAME_SPEED_MAX, Math.max(GAME_SPEED_MIN, g)) : 1;
    this.#highContrast = data.highContrast === true;
    this.#holdToToggle = data.holdToToggle === true;
    this.#pauseOnBlur = data.pauseOnBlur !== false;
    this.#toggleActions = strings(data.toggleActions) ?? [];
    this.#actions.clear();
    if (isObject(data.actions)) {
      for (const name of Object.keys(data.actions)) {
        const b = sanitizeBinding(data.actions[name]);
        if (b !== null && name.length > 0 && name.length <= MAX_NAME) this.#actions.set(name, b);
      }
    }
    for (const axis of ["x", "y"] as const) delete this.#axes[axis];
    if (isObject(data.axes)) {
      for (const axis of ["x", "y"] as const) {
        const a = sanitizeAxis(data.axes[axis]);
        if (a !== null) this.#axes[axis] = a;
      }
    }
    if (!notify) return;
    const after = this.toJSON();
    this.save();
    for (const key of Object.keys(after) as SettingKey[]) {
      if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) for (const fn of [...this.#listeners]) fn(key);
    }
  }
}
