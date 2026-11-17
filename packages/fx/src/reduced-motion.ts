/**
 * `prefers-reduced-motion`, read once and kept current.
 *
 * Every fx component that shakes, blinks or flashes asks {@link ReducedMotion.on} before it starts. The
 * media query is read through a small interface (`matchMedia`), so tests and non-browser hosts can pass
 * a fake, and a missing `matchMedia` means "no preference". A player setting (`auto`, `on`, `off`)
 * overrides the system value; `@griddle/a11y` exposes it as `player.settings.reducedMotion`.
 */

/** The part of `MediaQueryList` that is used. Old Safari only has `addListener`. */
export interface MediaQueryLike {
  readonly matches: boolean;
  addEventListener?(type: "change", listener: (event: { matches: boolean }) => void): void;
  removeEventListener?(type: "change", listener: (event: { matches: boolean }) => void): void;
  addListener?(listener: (event: { matches: boolean }) => void): void;
  removeListener?(listener: (event: { matches: boolean }) => void): void;
}

/** `window.matchMedia`, or a fake. */
export type MatchMedia = (query: string) => MediaQueryLike;

/** The player's choice: follow the system, or force it on or off. */
export type MotionSetting = "auto" | "on" | "off";

/** The media query that means "the user wants less motion". */
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Whether the player wants reduced motion. Reads the media query once, listens for `change`, and lets a
 * setting override it.
 *
 * @example
 * const motion = new ReducedMotion(window.matchMedia.bind(window));
 * if (!motion.on) camera.get(CameraShake)?.kick();
 */
export class ReducedMotion {
  #system = false;
  #setting: MotionSetting = "auto";
  #query: MediaQueryLike | null = null;
  readonly #listeners: ((on: boolean) => void)[] = [];
  readonly #onChange = (event: { matches: boolean }): void => {
    this.#system = event.matches;
    this.#notify();
  };

  /** `matchMedia` defaults to the browser's, when there is one. */
  constructor(matchMedia: MatchMedia | null = defaultMatchMedia()) {
    if (matchMedia === null) return;
    try {
      const q = matchMedia(REDUCED_MOTION_QUERY);
      this.#query = q;
      this.#system = q.matches;
      if (q.addEventListener !== undefined) q.addEventListener("change", this.#onChange);
      else if (q.addListener !== undefined) q.addListener(this.#onChange);
    } catch {
      // A host whose matchMedia throws has no preference to read.
      this.#query = null;
    }
  }

  /** True when motion should be reduced: the setting if it is `on` or `off`, the system preference otherwise. */
  get on(): boolean {
    return this.#setting === "auto" ? this.#system : this.#setting === "on";
  }

  /** The player's setting. */
  get setting(): MotionSetting {
    return this.#setting;
  }
  set setting(value: MotionSetting) {
    if (value === this.#setting) return;
    const before = this.on;
    this.#setting = value;
    if (this.on !== before) this.#notify();
  }

  /**
   * Calls `fn` whenever `on` changes. Returns the function that stops it.
   *
   * @example
   * const stop = motion.subscribe((on) => announce(on ? "Reduced motion on" : "Reduced motion off"));
   */
  subscribe(fn: (on: boolean) => void): () => void {
    this.#listeners.push(fn);
    return () => {
      const i = this.#listeners.indexOf(fn);
      if (i >= 0) this.#listeners.splice(i, 1);
    };
  }

  /** Stops listening to the media query. */
  dispose(): void {
    const q = this.#query;
    if (q === null) return;
    if (q.removeEventListener !== undefined) q.removeEventListener("change", this.#onChange);
    else if (q.removeListener !== undefined) q.removeListener(this.#onChange);
    this.#query = null;
    this.#listeners.length = 0;
  }

  #notify(): void {
    const on = this.on;
    for (let i = 0; i < this.#listeners.length; i++) this.#listeners[i]!(on);
  }
}

function defaultMatchMedia(): MatchMedia | null {
  const g = globalThis as { matchMedia?: MatchMedia };
  return typeof g.matchMedia === "function" ? g.matchMedia.bind(globalThis) : null;
}

let shared: ReducedMotion | null = null;

/**
 * The page-wide watcher every component uses unless its scene was given another. It is made on first use.
 *
 * @example
 * if (sharedReducedMotion().on) return;
 */
export function sharedReducedMotion(): ReducedMotion {
  return (shared ??= new ReducedMotion());
}

/** Replaces the page-wide watcher (tests, and hosts that own the setting). Returns the old one. */
export function setSharedReducedMotion(next: ReducedMotion | null): ReducedMotion | null {
  const old = shared;
  shared = next;
  return old;
}
