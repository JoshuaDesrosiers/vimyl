import { useEffect, useRef } from "react";
import type { FileNode, SpriteNode } from "@griddle/lang";
import { gridOf, paletteFor } from "./pixels";

/** Size of a filmstrip thumbnail, CSS pixels. */
const THUMB = 40;

/** One frame drawn small, whole pixels per sprite pixel when it fits. */
export function Thumb({ file, sprite, frame, size = THUMB }: { file: FileNode; sprite: SpriteNode; frame: number; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    const grid = gridOf(sprite, frame);
    const pal = paletteFor(file, sprite);
    if (c === null || c === undefined || grid === null || pal === null) return;
    const k = Math.max(1, Math.floor(size / Math.max(grid.w, grid.h)));
    const ox = (size - grid.w * k) >> 1;
    const oy = (size - grid.h * k) >> 1;
    c.clearRect(0, 0, size, size);
    const colors = new Map(pal.colors.map((x) => [x.char.charCodeAt(0), x.color]));
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        const col = colors.get(grid.data[y * grid.w + x]!);
        if (col === null || col === undefined) continue;
        c.fillStyle = col;
        c.fillRect(ox + x * k, oy + y * k, k, k);
      }
    }
  }, [file, sprite, frame, size]);
  return <canvas ref={ref} width={size} height={size} aria-hidden="true" style={{ width: size, height: size, imageRendering: "pixelated" }} />;
}

