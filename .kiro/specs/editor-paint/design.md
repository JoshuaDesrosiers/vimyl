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

## Implementation notes (as built)

### Layout
`@griddle/render` gets `paint-map.ts` (`mapAxis`, `stretchAxis`, `frameOf`, `paintTarget`; the renderer imports `frameOf` from it). Everything else is in `apps/editor/src`:

- `paint/`: `pixels` (frame grids of char codes, palettes, `CharIndex`), `shapes` (Bresenham, rectangle, mirror), `fill` (scanline flood fill), `stroke` (first-value record, dirty rectangle, one atlas patch per flush), `gesture` (pencil, eraser, fill, picker, line, rectangle), `select` (marquee, move, copy, paste), `paint-controller` (pointer and key gestures on the document), `keys` (pixel cursor, Space, Enter), `paint-state` (signals), `palette-model` (palette planners and warnings), `source-model` and `SourceEditor`, `ContextPalette`, `PaletteDialog`, `PaintDock`, `colorblind`.
- `import/`: `png`, `aseprite`, `quantize`, `import-core` (pure pipeline), `import-plan` (outcome to operations), `import.worker`, `import-client`, `import-action`, `ImportControls`.
- `stage/` changes: `StageHost` (surface, hit, atlas sink, in-place pixel patch, vision wrapper), `StageController` (paint delegate, asset refresh), `patches` (a `pixels` patch for `paintPixels`), `StageModel` (`reserve`, `vision`), `overlay` (pixel cursor and selection).

### What loads when (the editor's first load is a budget: `bundle-budget.test.ts`)
The entry has the tool names (`tools.ts`), the paint state, the stage's hit and atlas methods, the toolbar, and `palette-of.ts` (the number keys). The first time a paint tool is chosen the stage loads `paint-core` (controller, gestures, keyboard painter) and `Center` mounts the lazy `PaintDock` (context palette, source editor, palette editor, `palette-model`, `source-model`). The colorblind simulation loads when a mode other than normal vision is chosen (the stage rebuilds once to install the wrapper backend). The import action, the planner and the inline importer load on the first import; the importer itself runs in `import.worker`. Measured first load: 206.8 kB gz, Fast 4G model 1484 ms (budget 1500 ms).
### How a stroke works
1. A press asks the stage for the paintable nodes under the pixel (`paintHitsAt`: the node's `PaintSurface` from the live scene, so a state machine's `fill_low` is what is painted) and picks the selected node when it is among them, else the topmost. It selects that node.
2. The controller opens a `Stroke` over a copy of the sprite frame (from the AST) and a `Gesture` with the `Mapper` of the surface (`paintTarget` on the stage, the identity in the source editor).
3. Every pointer sample (all coalesced events) goes to the gesture. Pencil and eraser run Bresenham between artboard samples and map each pixel; line, rectangle and marquee map both ends (clamped to the surface) and work in sprite pixels. Mirror X/Y reflect across the sprite.
4. The stroke's dirty rectangle is pushed as one `patchAtlas` per animation frame, then the runtime redraws. Release flushes and runs one `paintPixels` command (sparse net changes), which is one undo step. The command reaches the stage like any edit and writes the same texels again (`StageHost.paintPixels`, one patch for the bounding box), so undo and redo repaint the atlas and never rebuild the scene.

### Deviations from the design above
- **Stretch formula.** The design's `a + floor((v - a) * srcMid / dstMid)` (and the mockup's `min(srcMid - 1, ...)`) differs from what the renderer draws, which samples at the pixel center: `floor((2d + 1) * src / (2 * drawn))`. `mapAxis` uses the renderer's formula; `paint-map.test.ts` rasterizes real draw lists (`expandNineSlice` and `rasterize`) and checks every drawn pixel against `paintTarget`. A stretched pixel maps to one source texel, so painting it changes the whole band it stands for. Progress fills always draw frame 0, so that is the frame painted.
- **Selection tool id.** The node select tool keeps the id `select`; the pixel selection tool is `marquee` (key M), so `Editor.tool` is one signal for both.
- **Palette edits rebuild the scene.** The remap tool and palette edits are one command made of `replaceDecl` operations over the palette, the sprites and the references that name a character (backgrounds, `fill=`, `color=`, timeline keys). The stage rebuilds the scene after them; there is no in-place atlas rewrite. Choosing a preset is the LUT swap (`RenderAssets.applyPreset`, one row per palette), as in `editor-shell`; "Apply preset to file" in the palette editor writes a preset's colors into the palettes.
- **Colorblind simulation.** It is the `ColorblindSim` post pass (GLSL and CPU twin, integer fixed point, registered with `registerPostPass`) run by `VisionBackend`, a `Backend` decorator the stage installs through the player's `host.createBackend` hook, so the runtime is untouched and the preview is never saved or exported. The matrices are the common sRGB-space approximations (rows sum to one: grays stay gray), not a linear-light model. The Playwright test checks the shader against the reference on the real WebGL2 backend in Chromium, Firefox and WebKit.
- **Importers.** PNG decoding is `png.ts` (all color types and depths, Adam7), not `createImageBitmap` plus `OffscreenCanvas`: browsers may color-manage and premultiply, which changes pixel values. Inflate (PNG and Aseprite cels) is `fflate`'s `unzlibSync`, not `DecompressionStream`: it is synchronous and runs the same in a worker, on the main thread and under test. When the page cannot make a worker the import runs on the calling thread (`WorkerImporter`).
- **Import result.** An import adds the sprites (and a palette when it makes one), a sprite node for each in the active artboard (layers stack at 0,0), nine-slice rules from nine-patch slices (a slice smaller than the canvas crops its sprite), and one timeline per tag and animated sprite (hold keys of `frame`). All of it is one command. A new palette is named `<file>_palette`.
- **Marquee on the stage.** The pixel selection is kept in sprite pixels. The stage draws it only over sprite nodes (drawn 1:1); for a nine-slice or a progress fill the source editor shows it.
- **Keyboard erase.** Right-click erases with the pointer; from the keyboard use the eraser tool (E). Alt+arrows move the selected pixels, Ctrl+C/X/V/A and Delete work with the select-pixels tool.

### Budgets (`apps/editor/src/paint/paint-budget.test.ts`, `bench/paint.bench.ts`)
- One frame of a pencil stroke (three samples, one atlas patch, a redraw): editor JavaScript median 0.06 ms, p95 0.23 ms on the stage controller, budget 4 ms (the browser keeps the rest of the 16 ms). The commit on release is at most 2.3 ms.
- A flood fill of 256 x 256: 0.2 to 0.6 ms in the bench, p95 at most 3 ms in the worst shapes tested, budget 5 ms.
- Import of a 256 x 256 PNG: about 10 ms in the worker, off the input path.

### Testing
- Property: `paintTarget` inverts the renderer for sprites, nine-slices (stretch and tile, any insets, any size) and progress fills; flood fill equals a reference BFS on random grids; a stroke's net change applied to the original grid gives the stroke's grid for any sequence of sets and resets; Bresenham has no gaps; palette merges leave no use of the merged character and undo restores the file; PNG encode/decode round-trips (every filter, depth and Adam7); damaged PNG and Aseprite bytes never throw; the CPU twin of the colorblind pass equals the reference.
- Unit: Aseprite fixtures written by an independent encoder (`import/test-files.ts`: layers, linked and compressed cels, indexed and gray, tags, slices); PNG quantizing; the stage controller with the real Canvas2D raster (pixels read back); the source editor, palette dialog and import controls in happy-dom with axe.
- Browsers (`e2e/editor/paint.spec.ts`, Chromium, Firefox, WebKit): painting with the real pointer and keyboard on WebGL2, the source editor and its guides, the colorblind shader against its reference, and an import through the real worker.
