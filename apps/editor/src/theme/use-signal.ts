/**
 * Hooks that connect React components to signals. A component subscribes to exactly the signal it reads, so only
 * the panels whose data changed render again.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { computed, effect, type ReadonlySignal } from "@preact/signals-react";

/**
 * Subscribes the calling component to `signal` and returns its current value.
 *
 * @example
 * const zoom = useSignalValue(stage.zoom);
 */
export function useSignalValue<T>(signal: ReadonlySignal<T>): T {
  const subscribe = useCallback(
    (onChange: () => void) => {
      let first = true;
      // `effect` runs once at once; that run only reads the value, so it must not trigger a render.
      return effect(() => {
        void signal.value;
        if (first) first = false;
        else onChange();
      });
    },
    [signal],
  );
  return useSyncExternalStore(subscribe, () => signal.peek(), () => signal.peek());
}

/**
 * Derives a value from signals inside the component: it renders again only when the derived value changes.
 *
 * @example
 * const label = useComputedValue(() => `${nodes.value.length} nodes`, [nodes]);
 */
export function useComputedValue<T>(fn: () => T, deps: readonly unknown[]): T {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sig = useMemo(() => computed(() => fnRef.current()), deps);
  return useSignalValue(sig);
}

/**
 * Reads `read()` after `trigger` has been quiet for `ms`, and shows the result. The signal that changes often is `trigger`; the
 * value is computed only when the timer fires, so a costly computation (validating a whole file) does not run on every change of
 * a drag. The first value is computed at once.
 *
 * @example
 * const problems = useDeferredRead(doc.file, () => doc.problems.peek(), 150);
 */
export function useDeferredRead<T>(trigger: ReadonlySignal<unknown> | null, read: () => T, ms: number): T {
  const readRef = useRef(read);
  readRef.current = read;
  const [value, setValue] = useState(() => read());
  useEffect(() => {
    setValue(readRef.current());
    if (trigger === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    const stop = effect(() => {
      void trigger.value;
      if (first) {
        first = false;
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => setValue(readRef.current()), ms);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [trigger, ms]);
  return value;
}