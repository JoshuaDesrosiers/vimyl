import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { placeFloating, type Placement, type Rect } from "./floating";

/** Props of {@link FloatingLayer}. */
export interface FloatingLayerProps {
  /** The element the layer opens next to, or a point (context menus). */
  anchor: RefObject<HTMLElement | null> | { x: number; y: number };
  prefer?: "below" | "above" | undefined;
  /** Receives the element that wraps the content, for outside-click detection. */
  layerRef?: RefObject<HTMLDivElement> | undefined;
  id?: string | undefined;
  zIndex?: number;
  children: (fit: { maxHeight: number; maxWidth: number }) => ReactNode;
}

function anchorRect(anchor: FloatingLayerProps["anchor"]): Rect {
  if ("current" in anchor) {
    const r = anchor.current?.getBoundingClientRect();
    return r === undefined ? { x: 0, y: 0, w: 0, h: 0 } : { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  return { x: anchor.x, y: anchor.y, w: 0, h: 0 };
}

/**
 * Renders floating content (menus, pickers) in a portal on `document.body`, so no panel's `overflow` or stacking
 * context can clip or cover it. The content is measured at its natural size, then placed with
 * {@link placeFloating}: it flips above or below to fit, stays inside the window horizontally, and gets a
 * `maxHeight` equal to the room on its side so long menus scroll instead of being cut off.
 */
export function FloatingLayer({ anchor, prefer = "below", layerRef, id, zIndex = 1000, children }: FloatingLayerProps) {
  const own = useRef<HTMLDivElement>(null);
  const ref = layerRef ?? own;
  const [place, setPlace] = useState<Placement | null>(null);
  const [fit, setFit] = useState({ maxHeight: 10000, maxWidth: 10000 });
  // a point anchor is a fresh object every render: key the effect on its coordinates, not its identity
  const refAnchor = "current" in anchor ? anchor : null;
  const pointKey = "current" in anchor ? "" : `${anchor.x},${anchor.y}`;
  const anchorNow = useRef(anchor);
  anchorNow.current = anchor;

  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || typeof window === "undefined") return;
    const measure = () => {
      // natural size: measure with no limits first
      const size = { w: el.scrollWidth, h: el.scrollHeight };
      const p = placeFloating(anchorRect(anchorNow.current), size, window.innerWidth, window.innerHeight, prefer);
      setPlace(p);
      setFit({ maxHeight: p.maxHeight, maxWidth: p.maxWidth });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [refAnchor, pointKey, prefer, ref]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={ref}
      id={id}
      style={{
        position: "fixed",
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        zIndex,
        visibility: place === null ? "hidden" : "visible",
      }}
    >
      {children(fit)}
    </div>,
    document.body,
  );
}
