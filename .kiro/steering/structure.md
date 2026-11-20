---
inclusion: always
---

# Project Structure

```
griddle/
├── .kiro/
│   ├── steering/      product, tech, structure, language, credits, roadmap
│   └── specs/         one folder per spec: requirements.md, design.md, tasks.md
├── design/
│   ├── griddle-type.html            working mockup (visual + behaviour reference)
│   └── reference/griddle-type.js    its script, for grepping
├── packages/
│   └── core/          @griddle/core: language, document, data, commands, render-to-string
│       └── src/
│           ├── lang/      lex, parse, build, vocab tables, compile, validate, lorem, colors, themes
│           ├── data/      conditions, interpolation, actions, prototype run state
│           ├── doc/       nodes, screens, tree ops, history, selectors, user classes, paths, persist
│           ├── cmd/       ":" command parser + executor, normal-mode key machine
│           ├── render/    screen → { html, css } strings, theme variables
│           └── index.ts   public API
└── apps/
    └── studio/        @griddle/studio: the editor (Vite, vanilla TS), built last
```

## Naming
- Files are `kebab-case.ts`. Tests sit next to their source as `*.test.ts`.
- Types are `PascalCase`. Functions and constants are `camelCase`. Frozen tables keep the reference's `UPPER` names.
- Package imports use `@griddle/core`. Inside the package, use relative imports.
