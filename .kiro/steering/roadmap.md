---
inclusion: always
---

# Roadmap & Spec Order

Each spec lives in `.kiro/specs/<name>/` as `requirements.md` (EARS), `design.md` and `tasks.md`. Build the specs in this order, one at a time. `language.md` is the shared reference for the class language.

| # | Spec | Where | Depends on | Status |
|---|---|---|---|---|
| 1 | `class-language` (lex, tree expressions, build, vocabulary tables, compile, validate, categories, Tailwind colors, themes, lorem) | packages/core/src/lang | – | implemented |
| 2 | `data-prototype` (conditions, `{interp}`, click/swipe/transition actions, run state) | packages/core/src/data | 1 | implemented |
| 3 | `document-commands` (nodes, screens, tree ops, undo, selectors, `:` commands, normal-mode keys, user classes, raw CSS, paths, save/load) | packages/core/src/doc, cmd | 1, 2 | implemented |
| 4 | `html-render` (screen to HTML + CSS strings, theme variables, device chrome, path SVG, motion classes) | packages/core/src/render | 1–3 | implemented |
| 5 | `studio-support` (style, brand, assets and roles in the document; edit operations for the panels; drawn paths; naming, suggestions and bar highlighting) | packages/core/src/doc, cmd | 1–4 | implemented |
| 6 | `studio-editor` (editor UI from the mockup on top of core) | apps/studio | 1–4 | implemented |
| 7 | `art-sample-empty` (drawing-app sample document; documents with no screens) | packages/core | 1–6 | implemented |
| 8 | `lazy-load` (`lazy` class: skeleton shimmer, staggered late arrival) | packages/core | 1–7 | implemented |
| 9 | `event-classes` (focus, focus-lost, hover, hold, dbl, seen, after, every, key, type-bind triggers) | packages/core | 1–8 | implemented |
| 10 | `layer-reorder` (moveNode for drag reordering in the layers panel) | packages/core | 1–9 | implemented |
| 11 | `screen-url` (per-screen address bar text, `:url`) | packages/core | 1–10 | implemented |
| 12 | `docs` (user Markdown docs in docs/, rendered by the studio docs page) | docs | 1–11 | implemented |

**Core** is specs 1–5, built by Kiro. Spec 6, the frontend, is built on top of the core.

When a spec is finished, change its status to `implemented`.
