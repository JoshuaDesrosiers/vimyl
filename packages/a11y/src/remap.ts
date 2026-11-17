/**
 * Capturing a new binding: "press the key or button you want for Jump".
 *
 * The settings dialog calls `captureBinding` when the player picks an action; the next key press (or gamepad button) becomes
 * the binding. Escape cancels. Gamepad buttons that are already down when the capture starts are ignored until they are
 * let go, so the press that opened the dialog is not captured. Timers and the gamepad poll are injected so tests run
 * without a browser.
 */
import type { ActionBinding, EventTargetLike, GamepadLike, InputEventLike } from "@griddle/core";

/** Options of {@link captureBinding}. */
export interface CaptureOptions {
  /** Returns the connected gamepads (`navigator.getGamepads`). Without it only keys are captured. */
  pollPad?: () => ArrayLike<GamepadLike | null>;
  /** How often to poll the gamepad, in ms. Default 50. */
  intervalMs?: number;
  /** The key that cancels. Default `Escape`. */
  cancelKey?: string;
  /** Timer functions. Default: the globals. */
  timers?: { setInterval(fn: () => void, ms: number): unknown; clearInterval(handle: unknown): void };
}

/** A capture in progress. */
export interface Capture {
  /** The binding that was pressed (`{ keys: [code] }` or `{ buttons: [index] }`), or `null` when cancelled. */
  readonly result: Promise<ActionBinding | null>;
  /** Stops listening and resolves `result` with `null`. Does nothing once it has settled. */
  cancel(): void;
}

/**
 * Waits for the next key or gamepad button.
 *
 * @example
 * const capture = captureBinding(window, { pollPad: () => navigator.getGamepads() });
 * const binding = await capture.result;
 * if (binding !== null) settings.remap("jump", binding);
 */
export function captureBinding(target: EventTargetLike, options: CaptureOptions = {}): Capture {
  const cancelKey = options.cancelKey ?? "Escape";
  const timers = options.timers ?? { setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>) };
  let settle: (b: ActionBinding | null) => void = () => undefined;
  const result = new Promise<ActionBinding | null>((resolve) => {
    settle = resolve;
  });
  let done = false;
  let handle: unknown = null;
  const heldAtStart = new Set<number>();

  const finish = (b: ActionBinding | null): void => {
    if (done) return;
    done = true;
    target.removeEventListener("keydown", onKey);
    if (handle !== null) timers.clearInterval(handle);
    settle(b);
  };
  const onKey = (e: InputEventLike): void => {
    const code = e.code !== undefined && e.code !== "" ? e.code : e.key;
    if (code === undefined || (e as { repeat?: boolean }).repeat === true) return;
    finish(code === cancelKey ? null : { keys: [code] });
  };
  target.addEventListener("keydown", onKey);

  const poll = options.pollPad;
  if (poll !== undefined) {
    let first = true;
    const scan = (): void => {
      const pads = poll();
      const down = new Set<number>();
      for (let p = 0; p < pads.length; p++) {
        const pad = pads[p];
        if (!pad) continue;
        for (let i = 0; i < pad.buttons.length; i++) {
          const b = pad.buttons[i];
          if (b === true || (typeof b === "object" && b !== null && b.pressed)) down.add(i);
        }
        break;
      }
      if (first) {
        for (const i of down) heldAtStart.add(i);
        first = false;
        return;
      }
      for (const i of [...heldAtStart]) if (!down.has(i)) heldAtStart.delete(i);
      for (const i of down) {
        if (!heldAtStart.has(i)) {
          finish({ buttons: [i] });
          return;
        }
      }
    };
    scan();
    if (!done) handle = timers.setInterval(scan, options.intervalMs ?? 50);
  }
  return { result, cancel: () => finish(null) };
}
