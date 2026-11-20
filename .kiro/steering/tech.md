---
inclusion: always
---

# Tech Stack & Conventions

## Stack
- **TypeScript 5.6, strict:** `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. ES2022 modules.
- **Monorepo:** pnpm workspaces (`packages/*`, `apps/*`). Node 22+.
- **`@griddle/core`** (`packages/core`): pure TypeScript with **no DOM and no globals**.
  - It owns the language, the document, data, commands and HTML/CSS string rendering.
  - Every function gets its context passed in: `{ dark, lofi, dev, w, data, paths, user }`. No module-level mutable state, except the frozen built-in tables.
- **`@griddle/studio`** (`apps/studio`): Vite and vanilla TypeScript. It is the editor UI and the only place that touches the DOM, `localStorage` or timers. Built last.
- **Tests:** Vitest. Tests are example-based and sit next to the source. See `credits.md` for how many.

## Porting rule
- `design/reference/griddle-type.js` is the behaviour oracle. Port its regexes, tables and rules faithfully into typed modules.
- When a spec and the reference disagree, the spec wins. When a spec is silent, the reference wins.
- Copy data tables verbatim: `THEMES`, `LOFI`, `PAT`, `KITS`, `FIX`, `PATHS`, `TWC`, `TS`, `RAD`, `SHD`, `LH`, `TRK`, `DEVS`, `BP` and the `VOCAB` descriptions. Copy them by grepping the reference, not by retyping from memory.

## Code rules
- Pure functions. State goes in and the new state comes out (`(doc, cmd) => { doc, log }`). Undo history is a value too.
- Errors are values: `{ ok: false, msg }` or `Diagnostic` lists. Never throw at the user.
- No `any`. Use discriminated unions with a `kind` field: AST items, content kinds, actions and commands.
- Use `import type` for types. Modules are small and named by what they do (`compile.ts`, `lex.ts`).
- Public exports go through `packages/core/src/index.ts`, each with a one-line doc comment.
- Node IDs come from an injectable counter (`makeIds(start)`), so tests are deterministic.
