/** A rectangle in viewport coordinates. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a floating element (menu, popover) goes, and how big it may get. */
export interface Placement {
  left: number;
  top: number;
  maxWidth: number;
  maxHeight: number;
  side: "below" | "above";
}

/**
 * Places a floating element of natural size `size` next to `anchor` inside a `vw` x `vh` viewport.
 * It opens on the `prefer`red side when it fits there, otherwise on the side with more room; its height is
 * capped to the room on that side (so it scrolls instead of running off screen), and it is shifted
 * horizontally so it never leaves the viewport. A point anchor (context menu) is a 0x0 rectangle.
 */
export function placeFloating(anchor: Rect, size: { w: number; h: number }, vw: number, vh: number, prefer: "below" | "above" = "below", margin = 8): Placement {
  const below = Math.max(0, vh - (anchor.y + anchor.h) - margin);
  const above = Math.max(0, anchor.y - margin);
  let side: "below" | "above" = prefer;
  if ((prefer === "below" ? below : above) < size.h) side = below >= above ? "below" : "above";
  const room = side === "below" ? below : above;
  const h = Math.min(size.h, room);
  const top = side === "below" ? anchor.y + anchor.h : anchor.y - h;
  const maxWidth = Math.max(0, vw - 2 * margin);
  const w = Math.min(size.w, maxWidth);
  const left = Math.min(Math.max(margin, anchor.x), Math.max(margin, vw - margin - w));
  return { left: Math.round(left), top: Math.round(top), maxWidth, maxHeight: Math.floor(room), side };
}
