# Design: Render Backends

## Interface
```ts
interface Backend {
  readonly kind: "webgl2" | "canvas2d";
  uploadAtlas(atlas: IndexAtlas): void;                  // full upload
  patchAtlas(x: number, y: number, w: number, h: number, data: Uint8Array): void;
  setPalette(slot: number, rgba: Uint32Array): void;     // LUT row
  begin(target: { w: number; h: number }): void;
  submit(list: DrawList): void;                          // packed Float32Array instances
  post(passes: readonly PostPass[]): void;
  present(canvas: HTMLCanvasElement, scale: number): void;
  resize(cssW: number, cssH: number, dpr: number): void;
  dispose(): void;
}
```
`DrawList` is a reused `Float32Array` of instances `[x, y, w, h, u, v, uw, vh, paletteSlot, flags]`, written by core each frame. Its capacity grows only when needed (amortized, never per frame).

## WebGL2
- Program 1 (sprite): instanced quad, samples the R8 index → palette LUT (`texelFetch`, integer coordinates). Index 0 = transparent (discard).
- Programs 2..n (post): full-screen triangle on the native FBO, ping-pong between two RGBA8 FBOs sized exactly to the artboard.
- Present: blit the native FBO to the default framebuffer at `scale` with NEAREST (`blitFramebuffer`), centered on integer offsets.
- Context loss: listen for `webglcontextlost`/`restored` and rebuild from the retained `IndexAtlas` and palettes.

## Canvas2D
- Keep a native-size `ImageData` with a `Uint32Array` view. Sprites blit through precomputed per-palette `ImageBitmap` caches, invalidated on LUT change. Post passes operate on the `Uint32Array`. Present with `drawImage` scaled, smoothing off.

## Golden tests
`packages/render/test/golden/*.grd` scenes render in both backends (Playwright, all 3 engines). Native buffers are compared byte-for-byte.

## Bench
`bench/render.bench.ts`: 50-node scene + 4 passes. Records CPU ms per frame and allocations.
