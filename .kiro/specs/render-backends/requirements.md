# Requirements: Render Backends

## Introduction
`@griddle/render` draws artboards pixel-perfectly and as fast as the platform allows. WebGL2 is primary and Canvas2D is the fallback. Both produce identical pixels. It answers "is this as fast as can be?" and "will this work everywhere?" for drawing.

## Requirements

### R1: Backend interface
1. A single `Backend` interface SHALL cover: atlas upload, palette LUT, draw list submission, post-pass execution, final upscale blit, resize and dispose.
2. The runtime SHALL pick WebGL2 when available and fall back to Canvas2D otherwise. A `backend: "webgl2" | "canvas2d" | "auto"` option SHALL force one.
3. WebGL2 and Canvas2D SHALL produce pixel-identical native-resolution output for every golden scene.

### R2: Palette-indexed atlas
1. All sprites SHALL be packed into one R8 index atlas (shelf packing) with a palette LUT texture.
2. Changing a palette SHALL update only the LUT (one upload).
3. Painting one pixel SHALL update one texel (`texSubImage2D` 1×1, or a dirty-rect in Canvas2D).

### R3: Drawing
1. Each artboard SHALL render in **one draw call** of instanced quads in WebGL2 (sprites, nine-slice pieces, rects, bitmap text glyphs, particles).
2. Nine-slice SHALL be expanded to ≤ 9 quads on geometry change only (cached). Tile mode SHALL use repeat UV math in the shader.
3. Rendering SHALL be at native resolution into an FBO. The final blit SHALL use an integer device-pixel scale with NEAREST sampling.

### R4: Post passes
1. Post components (Scanlines, DitherVignette, PaletteLock, Outline, ...) SHALL run as fragment passes on the native FBO in component order (ping-pong), and as `Uint32Array` passes in Canvas2D.
2. Adding a custom post pass SHALL be possible through `registerPostPass(name, { glsl, cpu })`.

### R5: Robustness
1. On WebGL context loss, the backend SHALL rebuild GPU resources from source data and resume without user action.
2. Fractional `devicePixelRatio` SHALL produce evenly sized pixels (no 1px seams or doubled rows).
3. The output canvas SHALL support `role`/`aria-label` attributes and focus (see `a11y-runtime`).

### R6: Performance
1. A 96×64 artboard with 50 nodes and 4 post passes SHALL take ≤ 0.3 ms CPU per frame on desktop and ≤ 1.5 ms on a mid-range phone.
2. Steady-state rendering SHALL allocate nothing per frame.
