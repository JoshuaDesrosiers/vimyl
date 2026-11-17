import { afterEach, describe, expect, it } from "vitest";
import { ReducedMotion, REDUCED_MOTION_QUERY, setSharedReducedMotion, sharedReducedMotion, type MediaQueryLike } from "./reduced-motion";

/** A fake media query list that tests can flip. */
function fakeQuery(initial: boolean, style: "event" | "legacy" = "event") {
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const q = {
    matches: initial,
    set(value: boolean) {
      q.matches = value;
      for (const l of [...listeners]) l({ matches: value });
    },
    listeners,
  } as Omit<MediaQueryLike, "matches"> & { matches: boolean; set(v: boolean): void; listeners: Set<(e: { matches: boolean }) => void> };
  if (style === "event") {
    (q as { addEventListener: MediaQueryLike["addEventListener"] }).addEventListener = (_t, l) => void listeners.add(l);
    (q as { removeEventListener: MediaQueryLike["removeEventListener"] }).removeEventListener = (_t, l) => void listeners.delete(l);
  } else {
    (q as { addListener: MediaQueryLike["addListener"] }).addListener = (l) => void listeners.add(l);
    (q as { removeListener: MediaQueryLike["removeListener"] }).removeListener = (l) => void listeners.delete(l);
  }
  return q;
}

afterEach(() => setSharedReducedMotion(null));

describe("ReducedMotion", () => {
  it("reads the media query once and follows `change` events", () => {
    const q = fakeQuery(false);
    let asked = "";
    const m = new ReducedMotion((query) => ((asked = query), q));
    expect(asked).toBe(REDUCED_MOTION_QUERY);
    expect(m.on).toBe(false);
    q.set(true);
    expect(m.on).toBe(true);
    q.set(false);
    expect(m.on).toBe(false);
  });

  it("starts from the current preference", () => {
    expect(new ReducedMotion(() => fakeQuery(true)).on).toBe(true);
  });

  it("works with the legacy addListener API (Safari before 14)", () => {
    const q = fakeQuery(false, "legacy");
    const m = new ReducedMotion(() => q);
    q.set(true);
    expect(m.on).toBe(true);
    m.dispose();
    expect(q.listeners.size).toBe(0);
  });

  it("the player setting overrides the system, and `auto` goes back to it", () => {
    const q = fakeQuery(true);
    const m = new ReducedMotion(() => q);
    m.setting = "off";
    expect(m.on).toBe(false);
    q.set(false);
    m.setting = "on";
    expect(m.on).toBe(true);
    m.setting = "auto";
    expect(m.on).toBe(false);
    expect(m.setting).toBe("auto");
  });

  it("subscribers hear about changes of `on`, and only those", () => {
    const q = fakeQuery(false);
    const m = new ReducedMotion(() => q);
    const seen: boolean[] = [];
    const stop = m.subscribe((on) => seen.push(on));
    q.set(true);
    m.setting = "on"; // still on: no change
    m.setting = "off"; // changes to off
    stop();
    m.setting = "on";
    expect(seen).toEqual([true, false]);
  });

  it("no matchMedia, or one that throws, means no preference", () => {
    expect(new ReducedMotion(null).on).toBe(false);
    expect(
      new ReducedMotion(() => {
        throw new Error("no");
      }).on,
    ).toBe(false);
    new ReducedMotion(null).dispose();
  });

  it("the shared watcher is made once and can be replaced", () => {
    const a = sharedReducedMotion();
    expect(sharedReducedMotion()).toBe(a);
    const mine = new ReducedMotion(null);
    expect(setSharedReducedMotion(mine)).toBe(a);
    expect(sharedReducedMotion()).toBe(mine);
  });
});

