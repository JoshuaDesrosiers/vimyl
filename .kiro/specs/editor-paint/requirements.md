# Requirements: Editor Painting & Palettes

## Introduction
Pixel tools for the editor. The signature feature is **in-place asset painting**: you paint directly on the artboard over any sprite, nine-slice, progress fill or prefab instance, and the edit lands on the source asset. A floating source editor, palette presets and import round it out.

## Requirements

### R1: Tools
1. Pencil (B), Eraser (E), Fill (G), Picker (I), Line (L), Rect (R, outline/filled), Select-pixels (M) with move/copy/paste, and Mirror X/Y toggles.
2. Right-click erases with any paint tool. Shift+click draws a line from the last point.
3. Tools SHALL be keyboard-usable: arrow keys move a pixel cursor on the stage, Space paints, Enter confirms a selection.

### R2: In-place painting
1. With a paint tool, clicking a paintable node SHALL select it and paint its **source asset** pixel.
2. Nine-slice mapping: corners 1:1; stretched edges and center map proportionally back to the source; tile mode maps by modulo. Painting one stretched pixel SHALL update the whole band it represents.
3. Sprites with frames SHALL paint the frame currently displayed (or the frame chosen in the source editor).
4. Progress fills SHALL paint the fill sprite currently shown (including state-machine overrides like `fill_low`).
5. Every instance using the asset SHALL update within the same frame.
6. One stroke SHALL be one undo command.

### R3: Source editor
1. When a paint tool is active and a paintable node is selected, a floating source editor SHALL show the asset at large zoom with grid, slice guides and frame chips, and accept painting.
2. The stage SHALL reserve space so the source editor never covers the artboard.
3. Slice guides SHALL be draggable to edit nine-slice margins (keyboard: focus a guide, arrow to move).

### R4: Palettes
1. Context palette near the stage while painting, showing chars and colors. Number keys 1–9 pick colors.
2. Palette presets SHALL swap colors while keeping chars (the whole scene re-skins). At runtime this is a LUT swap.
3. Palette editing: add, remove and reorder colors with contrast warnings. A remap tool merges two chars across all sprites.
4. A colorblind simulation preview (protanopia, deuteranopia, tritanopia) SHALL be available for the stage.

### R5: Import
1. PNG import SHALL quantize to the active palette (nearest, or create a new palette from unique colors when ≤ 64).
2. Aseprite import SHALL bring in layers as sprites, tags as timelines and slices as nine-slice rules.
3. Imports run in a worker.

### R6: Performance
1. Stroke latency ≤ 16 ms. A paint op updates only the touched texels (`patchAtlas`).
2. Flood fill on a 256×256 sprite ≤ 5 ms.
