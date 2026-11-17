/** Pure keyboard logic of splitters, menus and tab lists (WAI-ARIA authoring practices). */

/** Clamp to [min, max]. */
export function clampTo(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * The new value of a `role="separator"` splitter after a key: arrows move by `step` (`large` with Shift), Home and End
 * jump to the limits. Returns `null` when the key does nothing.
 *
 * @example
 * splitterKey("ArrowRight", 264, 160, 480, 8, false); // 272
 */
export function splitterKey(key: string, value: number, min: number, max: number, step: number, shift: boolean, invert = false): number | null {
  const big = step * 4;
  const d = shift ? big : step;
  const sign = invert ? -1 : 1;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return clampTo(value + sign * d, min, max);
    case "ArrowLeft":
    case "ArrowUp":
      return clampTo(value - sign * d, min, max);
    case "Home":
      return min;
    case "End":
      return max;
    default:
      return null;
  }
}

/** The value of a splitter while dragging: the start value plus the pointer travel, snapped to whole pixels. */
export function splitterDrag(start: number, delta: number, min: number, max: number, invert = false): number {
  return clampTo(Math.round(start + (invert ? -delta : delta)), min, max);
}

/** The index a menu or tab list moves to for a key, or -1 when the key is not a navigation key. Wraps around. */
export function listKey(key: string, index: number, count: number, orientation: "vertical" | "horizontal" = "vertical"): number {
  if (count <= 0) return -1;
  const next = orientation === "vertical" ? "ArrowDown" : "ArrowRight";
  const prev = orientation === "vertical" ? "ArrowUp" : "ArrowLeft";
  if (key === next) return (index + 1 + count) % count;
  if (key === prev) return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return -1;
}
