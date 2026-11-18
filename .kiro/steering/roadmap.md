---
inclusion: always
---

# Roadmap & Spec Order

Specs live in `.kiro/specs/<name>/` with `requirements.md` (EARS), `design.md` and `tasks.md`. Implement in this order. Each spec's tasks reference its requirements, and every spec must satisfy `quality-bar.md`.

| # | Spec | Package(s) | Depends on | Status |
|---|---|---|---|---|
| 1 | `grd-language` | lang | – | implemented |
| 2 | `engine-components` | core | 1 | implemented |
| 3 | `render-backends` | render | 2 | implemented |
| 4 | `physics-rapier` | physics | 2 | implemented |
| 5 | `fx-post-camera` | fx, render | 2, 3 | implemented |
| 6 | `a11y-runtime` | a11y, runtime | 2, 3 | implemented |
| 7 | `runtime-player` | runtime, react | 2–6 | implemented |
| 8 | `editor-shell` (layout, panels, modes, hierarchy, inspector generated from `@field`) | apps/editor | 1, 2, 7 | implemented |
| 9 | `editor-paint` (in-place painting, source editor, palettes) | apps/editor | 8 | implemented |
| 10 | `editor-animate` (timeline, state machine graph) | apps/editor | 8 | implemented |
| 11 | `editor-scripts` (code view, esbuild-wasm worker, hot reload, new component) | apps/editor | 8 | implemented |
| 12 | `editor-artboards` (artboard list, tabs, create/rename/duplicate/delete/resize, Fit all) | apps/editor | 8 | spec written |
| 13 | `nested-artboards` (artboard instances with binds and trigger forwards; runtime, render, editor edit-in-place) | lang, core, render, physics, a11y, runtime, apps/editor | 1–12 | spec written |
| 14 | `export-targets` (ESM, React, web component, single-file HTML, GIF/spritesheet) | runtime | 7 | spec written |
| 15 | `demo-showcase` (component proof of concept: fit-to-text button, health bar, toggle, badge bound to page data; no game) | apps/demo | 7, 13 | spec written |
| 16 | `pixel-fx-components` (Pixel Composer's effect vocabulary as live components: node effects, color, warp, light, pixel ops, generators, particles 2, MK presets, script effects; last) | fx, render, lang, core, apps/editor | 1–15 | spec written |

When a spec is finished, update its row. When a spec changes the `.grd` format, update `grd-language` first.
