# Requirements: Studio Editor

This spec covers `apps/studio`, the editor UI. It must look and behave like `design/griddle-type.html`, built on `@griddle/core`. The studio holds one `EditorState`. It feeds DOM events into core, re-renders, and carries out the effects core returns. It contains no language or document logic of its own.

## R1 App
1. `apps/studio` shall be a Vite + TypeScript app (`pnpm dev`). Its `index.html` is the mockup's markup and stylesheet. The inline script is replaced by `src/main.ts`.
2. The fonts (Geist, Material Symbols, theme fonts) shall load from Google Fonts. Fonts that core reports through `fonts` are added on demand.

## R2 Canvas
1. Every screen shall render with `renderScreen` into free-placed figures. Each figure shows:
   - a caption with the device icon, the name, the size and the breakpoint;
   - a delete button when there is more than one screen;
   - resize handles on the right edge, the bottom edge and the corner.
2. **Viewport:** pan, zoom (Ctrl/Cmd + wheel, plus the toolbar), and Fit (`zf`, `:fit`).
3. **Pointer actions:**
   - clicking selects; Shift-click adds to the multi-selection;
   - dragging a caption moves the screen (`moveScreen`);
   - dragging a handle resizes it (`resizeScreen`, which sets the device type);
   - double-clicking a caption or a layer name renames it;
   - dragging an `at-X,Y` element updates its `at-` class.
4. **Selection overlays:** the selection tag and the `is-*` classes come from core's render options.

## R3 Bar and keys
1. The bottom bar shall work like the mockup:
   - a mode chip; suggestions from `VOCAB` with arrow and Tab acceptance;
   - a key hint row;
   - a live preview while typing (`barInput`); Enter commits and Esc cancels.
2. Keydown on the page, when no input has focus, shall go to `normalKey`. The returned effects shall be carried out.
3. The command log and toasts shall show `Step.logs`.

## R4 Panels
1. **Left: layers tree.**
   - Collapsible, with selection.
   - Rename on double-click.
   - Delete buttons, which use `dropScreen` on roots.
2. **Right: tabs.**
   - **Classes:** the cheat grid or list, grouped or A–Z, with type chips and Tailwind swatches. Clicking a class inserts it.
   - **Style:** brand themes, roundness, fonts, palette swatches (Fill / Shift = Text / Alt = Border), and the paths library.
   - **Data:** a live editor for data keys.
   - **Raw:** raw CSS editing, plus a read-only view of the generated CSS.
3. **Top docks:**
   - the logo badge, which expands on hover;
   - toolbar toggles for lo-fi/hi-fi, light/dark and state preview;
   - a floating add-screen popover listing the `DEVS` presets.

## R5 Run player
1. `:run` and `gr` shall open the player overlay on the start screen, using `startRun`.
2. Taps and swipes shall go through `resolveTap`, `resolveSwipe` and `applyAction`, honouring `click-delay`. Transitions use `in-*` and `out-*` classes.
3. **Player bar:** the screen name, back, close, and data chips that flash when they change (`dataDiff`).

## R6 Drawing and saving
1. `:draw name` and `gd` shall open the draw overlay. On release, the stroke is saved as `path-name` with `pathFromPoints`.
2. `:w` shall save `serialize(doc)` to localStorage. The page loads that save on start, otherwise `sampleDoc()`. `:e!` resets the document.
