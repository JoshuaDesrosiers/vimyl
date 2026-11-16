# Design: Editor Painting & Palettes

## Paint target resolution
```ts
paintTarget(node, artPoint, displayState): { sprite: string; frame: number; sx: number; sy: number } | null
```
- sprite: `sx = px - x`, `sy = py - y`, `frame = displayed frame`.
- nine-slice: `mapAxis(v, drawn, src, a, b, mode)`. Corners map 1:1. In stretch mode, `a + floor((v - a) * srcMid / dstMid)`; in tile mode, `a + (v - a) % srcMid`. This is the same function the renderer uses in reverse (shared from `@griddle/render`, so it can never drift).
- progress: maps to the currently displayed fill sprite, scaled.
- prefab instance: its prefab's sprite.

Property test: for every drawn pixel, the renderer's forward mapping of `paintTarget(...)` produces that pixel's source texel.

## Strokes
Pointer events are coalesced (`getCoalescedEvents`) and Bresenham-interpolated between samples. Changed texels are accumulated into a dirty rect and pushed to the atlas once per animation frame. The undo command stores the sparse previous values.

## Source editor
A floating panel rendered by a small Canvas2D at integer cells. Guides are focusable elements (`role="slider"` per margin) so they work with the keyboard.

## Palettes
Palettes are `Uint32Array` LUT rows. Presets switch the active LUT row. The remap tool rewrites index data in the atlas and sprite sources as one command. The colorblind simulation is a post pass applied in the editor only.

## Import worker
`import.worker.ts`: PNG via `createImageBitmap` + OffscreenCanvas (falling back to a main-thread canvas). Aseprite is parsed with a small binary reader (header, frames, layers, cels with zlib via `DecompressionStream`, tags, slices).

## Testing
- Property: mapping inverse (above); flood fill equals a reference BFS on random grids.
- Unit: Aseprite fixtures (layers, tags, slices); PNG quantize.
- Perf: stroke latency trace; flood-fill bench.
