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

## Implementation notes (as built)

### Interface changes
- `present(scale)` takes no canvas: a backend is created for one output canvas (`createBackend(canvas, { backend })`), because a canvas has exactly one context type. `begin(target)` takes `{ w, h, clear }` (packed RGBA clear color, `0` = transparent). `readNative(out)` was added (golden tests, GIF/PNG export). `Backend` also exposes `contextLost` and `diagnostics`.
- `computeLayout(availCssW, availCssH, dpr, w, h)` gives the integer scale and offsets; `resize` sets the backing store to `round(css * dpr)` and the CSS size to `backing / dpr`. Both backends set `image-rendering: pixelated` and never touch `role`, `aria-label` or `tabindex` (R5.3).
- `DrawList` instance `flags`: low byte = bits `SOLID`, `MASK`, `TILE_X`, `TILE_Y`, `FLIP_X`, `FLIP_Y`; bits 8..15 = override palette index (solid fills, glyph and flash silhouettes). Stretch maps `sx = floor((2*dx + 1) * uw / (2*w))`, tile maps `sx = dx % uw`. The scene renderer (`SceneRenderer`, in this package, depends on `@griddle/core`) writes the list; core stays free of rendering.

### Palette and atlas
- Palette index 0 is transparent. A palette color is transparent or opaque (alpha < 128 is transparent): pixel art has no blending, which is what keeps the two backends byte-identical.
- The atlas is an `R8UI` texture (integer `usampler2D`, `texelFetch`), the LUT an `RGBA8` texture of `256 x slots`. A palette swap is one `texSubImage2D` of one row; a painted pixel is one `texSubImage2D` of one texel; both also update the retained CPU copies used for context-loss recovery.
- `RenderAssetsData` (atlas bytes, palettes, sprite frames, nine-slice rules, font, backgrounds, default and darkest color) is the serializable form the export bundle stores. `buildAssetsData(file)` makes it from a parsed `.grd` and is tooling, not part of the runtime size budget.

### Post passes
- A pass is `registerPostPass(name, { glsl, cpu })`. Components hand the backend `PostPass { name, uniforms(): Int32Array }` (up to 32 integers, the shader's `ivec4 u_p[8]`). The GLSL and the CPU twin are looked up by name, so shaders compile once per definition and disabling a component removes only its draw.
- Everything is integer math (bytes in and out, quantized uniforms, fixed-point vignette distances), so no rounding mode can make the backends differ. Built-ins: `ScanlinesPass`, `DitherVignettePass`, `PaletteLockPass`, `OutlinePass` (the fx components will wrap them).

### Deviations from the original design
1. **Canvas2D rasterizes from the index atlas and the LUT** instead of keeping per-palette `ImageBitmap` caches. `ImageBitmap` creation is asynchronous (it cannot be byte-deterministic per frame) and a palette swap would have to rebuild caches; the CPU rasterizer needs no cache, a palette swap or painted pixel shows on the next frame, and it doubles as the reference the shader is tested against. Measured: 0.11 ms per frame for the 50-node, 4-pass scene.
2. **Post-pass interface**: `PostPass` carries `name` and integer `uniforms()`; the `glsl` and `cpu` live in the registry (the `fx-post-camera` design listed them on the pass, with a float `Float32Array` of uniforms). Integers are what make the output identical.
3. **`createBackend("auto")` probes a throwaway context** (the sprite program must compile, no major performance caveat) because a canvas that got a WebGL context cannot become a 2D canvas. After a context that never comes back, the runtime must swap canvases itself (`onContextLost` is provided).
4. **Vertex corners come from a static buffer**, not `gl_VertexID`, so no driver can reject an instanced draw whose attributes all have a divisor.
5. **Size**: the runtime path of the renderer is 10.8 kB min+gz against the 11 kB left of the 25 kB runtime budget after `@griddle/core` (14 kB). The glyph pixels of the built-in font (`mite.ts`) and `buildAssetsData` are tooling and tree-shaken out.

### Testing
- Node (vitest): atlas, layout, nine-slice and raster properties (the raster is checked against an independent naive per-pixel reference), post passes, both backends on recording fakes (one draw call per frame, one texel per patch, LUT-only palette swap, context loss and restore with a stale-handle detector, dispose), assets and scene layout on `examples/hud.grd` and the golden scenes, size and zero-allocation tests, the 0.3 ms budget.
- Browsers (`e2e/golden.spec.ts`, Playwright): the golden scenes on WebGL2 and Canvas2D must be byte-identical to each other and to `test/golden/expected.json`; palette recolor and one-texel paint parity; exact integer upscale at DPR 1 to 2.625; real context loss and restore. Verified on Chromium, Firefox, WebKit and installed Edge. Update the hashes with `GRIDDLE_UPDATE_GOLDEN=1 pnpm test -- golden` after a deliberate change.
### Added by `fx-post-camera`
- `SceneRenderer.fx` is a `RenderFx` (`tintColor`, `shakeX/shakeY`, `overlay`) that `@griddle/fx` implements: a flash is a `MASK` silhouette of the sprite, particles solid 1x1 instances appended to the list. `draw(scene, cam)` takes the camera node (extra cameras), and `render` sizes the frame from the scene camera node (`Camera.width` x `Camera.height`, the artboard size by default). Without an `fx` the renderer behaves as before.
- Allocation: a frame is 0 B in every scene of a process. The clear color is copied into the frame target only when it changed (a color above 2^31 stored in an object field cost a heap number per frame from the second scene on).
- Size: the runtime path is 11.00 kB min+gz of 11 kB; two diagnostic hints and a duplicate message of `registerPostPass` were folded to make room.

### Added by the owner's round-2 feedback (text size, fonts, DamageTrail removal)
- **Text size and fonts.** `RenderAssetsData.fonts` holds the fonts a file declares (`font` decl, see `grd-language` R3b) next to the built-in `font` (`mite`); `RenderAssets.fontOf(name)` gives a font by name (the built-in one for `""` or an unknown name). `buildAssetsData` packs one glyph strip per font into the atlas (ink is palette index 1, drawn as a mask in the text color). A text node's `fontSize` (1..8) scales the glyphs by a whole number: `SceneRenderer` pushes each glyph as a MASK quad of `glyphW*k x glyphH*k` with the source `glyphW x glyphH` (`DrawList.mask(..., uw, vh)`), which both backends already stretch with the same integer nearest rule (`floor((2d+1)*uw/(2w))` is exactly `floor(d/k)`), so WebGL2 and Canvas2D stay byte-identical. Size 1 draws the same pixels as before. Layout (width, height, centering in a parent box) uses the scaled glyph size; `NodeRects` in `@griddle/a11y` does the same.
- **Glyph lookup** is a table worked out once per font: the char's glyph, else the capital's for a lowercase letter, else `?`'s (or glyph 0).
- **Golden scene** `text-sizes` (sizes 1, 2 and 3 of `mite`, the declared 5x7 font at 1 and 2). `text.test.ts` checks every scale 1..8 against nearest-neighbor scaling of the size-1 picture.
- **Size**: `RenderFx.trail` and its call went away with `DamageTrail`. The shelf packer (`ShelfAtlas`, `atlas-packer.ts`) moved out of the runtime atlas class (`IndexAtlas` keeps `data`, `patch`, `get`): only the asset builder places regions, so a shipped game no longer carries the packing code. The runtime path is 10.85 kB min+gz of 11 kB.
