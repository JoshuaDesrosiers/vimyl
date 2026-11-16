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
