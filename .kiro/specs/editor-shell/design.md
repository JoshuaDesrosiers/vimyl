# Design: Editor Shell

## Architecture
```
apps/editor/src/
  model/        document store (signals): project, files, AST, selection, mode, play state
  commands/     command stack (do/undo), command types per mutation
  io/           fs-access, zip import/export, IndexedDB autosave
  panels/       Hierarchy, Data, Scripts, Animations, Assets, Inspector
  inspector/    field controls keyed by FieldType; ComponentSection; AddComponentMenu
  stage/        viewport (runtime host), overlays (selection, guides, colliders), tools
  play/         sandboxed iframe host, postMessage protocol
  theme/        tokens.css (design-system.md), primitives (Button, Seg, Tab, Tree, Menu)
```
- **Single source of truth:** the parsed `.grd` AST plus the scripts. Commands mutate the AST through typed operations (`setField`, `addComponent`, `moveNode`, `paintPixels`, ...). The runtime scene is rebuilt incrementally from AST diffs. Each op maps to a runtime patch, so there's no full reload.
- **Signals:** `@preact/signals-react`. Each panel subscribes to the narrowest slice (e.g. `selection.value`, `ast.nodes[id].components`).

## Inspector generation
`ComponentSection({ instance, schema })` maps `schema.fields` to `FieldControl[type]`. Built-in schemas come from `@griddle/fx`/`@griddle/physics`. Script schemas come from the scripts worker (see `editor-scripts`). Scrubbing coalesces into one undo entry per gesture.

## Play protocol (postMessage)
```
editor → frame: { t:"load", bundle } { t:"play" } { t:"stop" } { t:"patch", ops } { t:"setData", path, value }
frame → editor: { t:"state", machine, state } { t:"data", path, value } { t:"diag", ... } { t:"stats", ms, ents }
```
The frame is `<iframe sandbox="allow-scripts">` loading a tiny host page with the runtime. Messages are batched per animation frame.

## Accessibility
- `Tree` implements the WAI-ARIA tree pattern.
- `Tablist`, `Menu` and `Dialog` follow the APG patterns.
- Splitters are `role="separator"` with `aria-valuenow`.
- The live region lives in the status bar.

## Testing
- Unit: command undo/redo inverse (property: any random op sequence followed by full undo returns the original AST).
- E2E (Playwright): keyboard-only journeys for selecting, editing a field, adding a component, play/stop. Plus axe.
- Perf: stroke latency trace, cold-load budget in CI (Lighthouse CI on the built app).

## Implementation notes (as built)

### Layout of `apps/editor/src`
`theme/` (tokens, primitives, signal hooks, live region), `model/` (immutable AST helpers, typed ops with inverses, document, project, selection, schemas, script scanner), `commands/` (undo stack with coalescing), `io/` (zip, File System Access, IndexedDB drafts, autosave, session), `layout/` (shell, title bar, toolbar), `panels/` (hierarchy, data, lists), `inspector/` (generated from schemas), `stage/` (viewport, tools, patches, controller), `play/` (protocol, esbuild-wasm worker, frame host, sandboxed iframe, session), `status/`, `code/`, `center/`, `app/`. Vite builds two pages: `index.html` (the editor) and `play.html` (the sandboxed play frame, which needs `Access-Control-Allow-Origin: *` on its assets, see `public/_headers`).

### Deviations from the design above
- **Stage updates.** The stage runs the real `@griddle/runtime`, paused, on the printed `.grd`. Property, field and view model edits are applied in place (`stage/patches.ts`); structural edits rebuild the scene (at most once per frame, the old picture stays until the new one is ready). The design's "incremental from AST diffs" was not built: the patch table covers the high-rate edits (drags, scrubbing) and a rebuild is cheap for artboards of this size. Two small API additions support it: `Player.redraw()` (runtime) and `Scene.refresh()` (core) evaluate machines, timelines and bindings once and draw, for a scene that is not playing.
- **Script schemas** come from a static scanner (`model/script-scan.ts`) until `editor-scripts` replaces it with real extraction through the build worker (`Project.extractedSchemas`).
- **Code mode and the Animate dock** list their content read-only. Their editors belong to `editor-scripts` and `editor-animate`.
- **Export** in the toolbar downloads the project as a `.zip`. The export targets are the `export-targets` spec.
- **Palette preset** on the stage is a preview, not saved in the file.
- **Play edits.** Edits made while playing go on the document's undo stack above a baseline. Stop rewinds to the baseline, so the file is exactly as before. "Keep changes" writes the live view model values to the defaults and moves the baseline. Saving and opening are blocked while playing.
- **Space** is a tap (play/pause) or a hold with a drag (pan) on the stage, decided by whether the pointer moved.
- `window.__griddle` exposes the editor object for the browser tests.

### Budgets and how they are measured (R9)
- **Cold load <= 2 s** on a CPU throttled 2x: `e2e/editor/perf.spec.ts` (best of three fresh contexts, GPU process warmed first because that is the browser starting, not the editor). Measured 0.65 to 1.3 s. `apps/editor/src/bundle-budget.test.ts` budgets the bytes (first load about 200 kB gzip) and a modelled Fast 4G time (1.5 s of the 2 s; the rest is CPU).
- **Drag input-to-update <= 16 ms p95**: from the start of the editor's pointer handler to React's commit of every panel (the DOM mutation callback), with the Canvas2D backend, because headless Chromium has only a software WebGL that blocks the main thread for tens of milliseconds per frame. Measured p95 about 14 ms on a busy shared machine, median 3 ms. Input-to-paint with the WebGL2 backend is printed and asserted only when `GRIDDLE_E2E_PAINT_BUDGET` is set (for runs on a machine with a GPU). `stage/stage-budget.test.ts` holds the controller's own JavaScript to 4 ms p95 per move (measured 0.1 ms) and `bench/editor.bench.ts` times the model on a 1000-node artboard.
- **Accessibility**: axe-core (wcag2a, wcag2aa, wcag21a/aa, wcag22aa) runs in real browsers at start, with a selection, with the add menu open, in every mode and while playing; a keyboard-only journey, a focus-outline check and a `prefers-reduced-motion` check run in Chromium, Firefox and WebKit.

## Notes after the first-load and zoom work
- **Stage zoom gestures** (`stage/pinch.ts`, `stage/pinch-touch.ts`). The wheel listener is non-passive and calls `preventDefault` only for Ctrl/Cmd+wheel (a trackpad pinch), so the page does not zoom. The stage has `touch-action: none`. Two-finger touches pinch and pan in whole zoom steps, and Safari's `gesture*` events are prevented. The touch part is a lazy chunk; touches that arrive before it loads are replayed.
- **Zoom shortcuts.** Ctrl +, Ctrl - and Ctrl 0 belong to the stage only while it has focus (`takesCommand` in `app/shortcuts.ts`). Elsewhere they zoom the browser page (WCAG 1.4.4).
- **First load.** The first load is about 189 kB gz and a modelled 1397 ms on Fast 4G (budget 1400 ms, 200 kB, enforced by `bundle-budget.test.ts`). Code mode, the node inspector, the dialogs, menu lists, import controls, the play frame, the zip reader and the full font faces are separate chunks (`theme/loadable.ts`). Fonts ship as a Latin subset first (`scripts/subset-fonts.py`).
- **Mockup comparison.** Inspector sections (properties, data binding, artboard, palette preset, physics world, runtime stats) are `details.sec` with a `-`/`+` summary like the mockup. Property labels truncate with an ellipsis, the status bar hint shrinks with an ellipsis so the resolution label stays visible, and component headers put the category on the right.
