/**
 * Hold-to-toggle: for players who cannot keep a key down.
 *
 * `holdToToggleTarget(window, settings)` returns an event target to give to `scene.input.attach(...)`. While
 * `settings.holdToToggle` is on, the movement keys (both axes) and the keys of the actions in `settings.toggleActions`
 * latch: the first press holds, the next press lets go, key-up events and key repeat are ignored. Pressing the opposite
 * direction of an axis lets go of the one that was latched, so the player is never stuck pushing both ways. With the setting
 * off, events pass through untouched. Turning the setting off lets go of everything that is latched.
 *
 * It is a filter between the DOM and `InputState`, so the engine's input code stays as it is.
 */
import type { EventTargetLike, InputEventLike } from "@griddle/core";
import type { A11ySettings } from "./settings";

type Listener = (event: InputEventLike) => void;
type KeyEvent = InputEventLike & { readonly repeat?: boolean };

/** An event target with the hold-to-toggle filter in front of it. */
export interface ToggleTarget extends EventTargetLike {
  /** Codes that are latched on right now. */
  readonly latched: ReadonlySet<string>;
  /** Stops following the settings. */
  dispose(): void;
}

/**
 * Wraps `target` with the filter.
 *
 * @example
 * const detach = scene.input.attach(holdToToggleTarget(window, settings));
 */
export function holdToToggleTarget(target: EventTargetLike, settings: Pick<A11ySettings, "holdToToggle" | "toggleActions" | "axisOf" | "bindingOf" | "subscribe">): ToggleTarget {
  const latched = new Set<string>();
  // By event type, then listener: one listener may serve two types (`pointerup` and `pointercancel`), and each needs its own wrapper removed.
  const wrapped = new Map<string, Map<Listener, Listener>>();
  const keyups: Listener[] = [];

  /** The keys on the other side of the axis `code` belongs to, or `null` when `code` does not latch. */
  const opposites = (code: string): readonly string[] | null => {
    for (const axis of ["x", "y"] as const) {
      const a = settings.axisOf(axis);
      if (a.neg.includes(code)) return a.pos;
      if (a.pos.includes(code)) return a.neg;
    }
    for (const name of settings.toggleActions) if (settings.bindingOf(name)?.keys?.includes(code)) return [];
    return null;
  };

  const release = (code: string): void => {
    latched.delete(code);
    const up: InputEventLike = { type: "keyup", code };
    for (const fn of keyups) fn(up);
  };

  const wrap = (type: string, fn: Listener): Listener => {
    if (type === "keydown") {
      return (e) => {
        const code = e.code !== undefined && e.code !== "" ? e.code : e.key;
        const others = code === undefined || !settings.holdToToggle ? null : opposites(code);
        if (code === undefined || others === null) return fn(e);
        if ((e as KeyEvent).repeat === true) return;
        if (latched.has(code)) return release(code);
        for (const o of others) if (latched.has(o)) release(o);
        latched.add(code);
        fn(e);
      };
    }
    if (type === "keyup") {
      return (e) => {
        const code = e.code !== undefined && e.code !== "" ? e.code : e.key;
        if (settings.holdToToggle && code !== undefined && (latched.has(code) || opposites(code) !== null)) return;
        fn(e);
      };
    }
    if (type === "blur") {
      return (e) => {
        latched.clear();
        fn(e);
      };
    }
    return fn;
  };

  const stop = settings.subscribe((key) => {
    if (key === "holdToToggle" && !settings.holdToToggle) for (const code of [...latched]) release(code);
  });

  return {
    latched,
    addEventListener(type, listener) {
      const w = wrap(type, listener);
      let byListener = wrapped.get(type);
      if (byListener === undefined) wrapped.set(type, (byListener = new Map()));
      byListener.set(listener, w);
      if (type === "keyup") keyups.push(listener);
      target.addEventListener(type, w);
    },
    removeEventListener(type, listener) {
      const w = wrapped.get(type)?.get(listener);
      if (w === undefined) return;
      wrapped.get(type)!.delete(listener);
      if (type === "keyup") {
        const i = keyups.indexOf(listener);
        if (i >= 0) keyups.splice(i, 1);
      }
      target.removeEventListener(type, w);
    },
    dispose() {
      stop();
    },
  };
}
