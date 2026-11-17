import { useEffect, useState } from "react";

/**
 * A module that loads when it is first needed, or earlier when the browser is idle. React's `lazy` suspends on the first render of
 * every tree; this keeps the module in a variable, so once it has loaded (by use or by prefetch) a component renders at once and
 * a test can `await` the load once.
 *
 * @example
 * const nodeInspector = loadable(() => import("./NodeInspector"));
 * const mod = useLoaded(nodeInspector); // null until loaded
 */
export interface Loadable<M> {
  /** The module when it has loaded. */
  get(): M | null;
  /** Starts (once) and awaits the load. */
  load(): Promise<M>;
}

export function loadable<M>(importer: () => Promise<M>): Loadable<M> {
  let mod: M | null = null;
  let pending: Promise<M> | null = null;
  return {
    get: () => mod,
    load: () => (pending ??= importer().then((m) => (mod = m))),
  };
}

/** Runs `fn` when the browser is idle (a timeout where `requestIdleCallback` does not exist). Returns a function that cancels it. */
export function whenIdle(fn: () => void): () => void {
  const w = typeof window !== "undefined" ? (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void }) : undefined;
  if (w?.requestIdleCallback !== undefined) {
    const id = w.requestIdleCallback(fn, { timeout: 2000 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = setTimeout(fn, 300);
  return () => clearTimeout(id);
}

/**
 * The module of a {@link Loadable} once it is there, `null` before. With `prefetch` the load starts when the browser is idle after
 * the first render, so what the first frame does not need is already in the cache when the user reaches for it.
 */
export function useLoaded<M>(l: Loadable<M>, prefetch = true): M | null {
  const [mod, setMod] = useState<M | null>(l.get());
  useEffect(() => {
    if (mod !== null) return;
    let live = true;
    const start = (): void => void l.load().then((m) => live && setMod(m), () => undefined);
    const cancel = prefetch ? whenIdle(start) : (start(), () => undefined);
    return () => {
      live = false;
      cancel();
    };
  }, [l, mod, prefetch]);
  return mod;
}
