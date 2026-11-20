---
inclusion: always
---

# Roadmap & Spec Order

Each spec lives in `.kiro/specs/<name>/` as `requirements.md` (EARS), `design.md` and `tasks.md`. Build the specs in this order, one at a time. `language.md` is the shared reference for the class language.

| # | Spec | Where | Depends on | Status |
|---|---|---|---|---|
| 1 | `class-language` (lex, tree expressions, build, vocabulary tables, compile, validate, categories, Tailwind colors, themes, lorem) | packages/core/src/lang | – | spec written |
| 2 | `data-prototype` (conditions, `{interp}`, click/swipe/transition actions, run state) | packages/core/src/data | 1 | spec written |
| 3 | `document-commands` (nodes, screens, tree ops, undo, selectors, `:` commands, normal-mode keys, user classes, raw CSS, paths, save/load) | packages/core/src/doc, cmd | 1, 2 | spec written |
| 4 | `html-render` (screen to HTML + CSS strings, theme variables, device chrome, path SVG, motion classes) | packages/core/src/render | 1–3 | spec written |
| 5 | `studio-editor` (editor UI from the mockup on top of core) | apps/studio | 1–4 | spec written |

**Core** is specs 1–4. Spec 5, the frontend, may be built separately.

When a spec is finished, change its status to `implemented`.
