---
inclusion: always
---

# Roadmap & Spec Order

Specs live in `.kiro/specs/<name>/` with `requirements.md` (EARS), `design.md` and `tasks.md`. Implement in this order. Each spec's tasks reference its requirements, and every spec must satisfy `quality-bar.md`.

| # | Spec | Package(s) | Depends on | Status |
|---|---|---|---|---|
| 1 | `grd-language` | lang | – | spec written |
| 2 | `engine-components` | core | 1 | spec written |
| 3 | `render-backends` | render | 2 | spec written |
| 4 | `physics-rapier` | physics | 2 | spec written |
| 5 | `fx-post-camera` | fx, render | 2, 3 | spec written |
| 6 | `a11y-runtime` | a11y, runtime | 2, 3 | spec written |
| 7 | `runtime-player` | runtime, react | 2–6 | spec written |
| 8 | `editor-shell` (layout, panels, modes, hierarchy, inspector generated from `@field`) | apps/editor | 1, 2, 7 | spec written |
| 9 | `editor-paint` (in-place painting, source editor, palettes) | apps/editor | 8 | spec written |
| 10 | `editor-animate` (timeline, state machine graph) | apps/editor | 8 | spec written |
| 11 | `editor-scripts` (code view, esbuild-wasm worker, hot reload, new component) | apps/editor | 8 | spec written |
| 12 | `export-targets` (ESM, React, web component, single-file HTML, GIF/spritesheet) | runtime | 7 | spec written |
| 13 | `demo-showcase` (HUD + platformer from `examples/`) | apps/demo | 7 | spec written |

When a spec is finished, update its row. When a spec changes the `.grd` format, update `grd-language` first.
