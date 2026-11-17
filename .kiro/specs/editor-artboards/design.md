# Design: Editor Artboard Manager

## Model
- `Project.activeScope` (already present) becomes `Project.openTabs: string[]` + `Project.active: string`, persisted per project in IndexedDB with the panel sizes.
- Per-artboard view state (`zoom`, `scroll`, `selection`, dock tab, playhead) lives in a `Map<artboardName, ViewState>` signal; switching swaps the stage's scene through the existing rebuild path.

## Commands (typed ops with inverses, `model/ops.ts`)
`addArtboard`, `renameArtboard` (rewrites `artboard_instance` references, see `nested-artboards`), `duplicateArtboard`, `removeArtboard` (with replacement ops for references), `moveArtboard`, `resizeArtboard` (anchor → node moves). Timelines and machines belong to an artboard when every track or state refers to its nodes; duplicate copies those and renames them `<name>_copy` when needed.

## UI
- `panels/ArtboardsSection.tsx` (listbox + context menu + thumbnails), `stage/ArtboardTabs.tsx` (tablist in the space bar), `dialogs/NewArtboardDialog.tsx`.
- Thumbnails: a small offscreen `Player` per artboard on the Canvas2D backend at native resolution, redrawn on a 1 s idle timer when that artboard's AST changed, then blitted into a `<canvas>`; disposed when the list unmounts.
- "Fit all": the stage draws each artboard's native buffer into one viewport at a shared integer zoom with 16 px gaps and labels.

## Testing
- Property: random sequences of artboard ops, then undo all, restore the AST.
- Unit: rename reference rewriting; delete with references; resize anchors.
- E2E: keyboard journey; axe; switching budget trace.
