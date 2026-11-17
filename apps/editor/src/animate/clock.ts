/**
 * The clock of the previews: milliseconds and "call me on the next frame". The editor uses the browser's; tests pass a fake that
 * they advance by hand, so playback is checked without waiting.
 */
export interface Clock {
  /** Milliseconds, monotonic. */
  now(): number;
  /** Calls `fn` once on the next animation frame. Returns the function that cancels the call. */
  frame(fn: () => void): () => void;
}

/**
 * The browser clock: `performance.now` and `requestAnimationFrame`, with `setTimeout` where animation frames do not exist.
 *
 * @example
 * const stop = browserClock().frame(() => draw());
 */
export function browserClock(): Clock {
  const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : null;
  return {
    now: () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
    frame: (fn) => {
      if (raf !== null) {
        const id = raf(() => fn());
        return () => cancelAnimationFrame(id);
      }
      const id = setTimeout(fn, 16);
      return () => clearTimeout(id);
    },
  };
}
