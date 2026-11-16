---
inclusion: always
---

# Project Structure

```
griddle/
├── .kiro/
│   ├── steering/          product, tech, structure, quality-bar, design-system, roadmap, ...
│   ├── specs/             one folder per feature: requirements.md, design.md, tasks.md
│   └── hooks/             automation (validate .grd, tests, perf, a11y, component schema)
├── packages/
│   ├── lang/              @griddle/lang: .grd language
│   ├── core/              @griddle/core: scene graph, components, timelines, machines, bindings, loop
│   ├── render/            @griddle/render: WebGL2 + Canvas2D backends, atlas, palette LUT, post passes
│   ├── physics/           @griddle/physics: Rapier adapter
│   ├── fx/                @griddle/fx: effects, behaviours, cameras, post-processing components
│   ├── a11y/              @griddle/a11y: DOM mirror, motion and flash guards
│   ├── runtime/           @griddle/runtime: player API, <griddle-player>
│   └── react/             @griddle/react: <Griddle />
├── apps/
│   ├── editor/            the IDE
│   └── demo/              HUD + platformer showcase
├── bench/                 performance benchmarks (run in CI)
├── design/                mockup.html: visual + interaction reference
└── examples/              hud.grd + scripts/ (used by tests and the demo)
```

## Naming
- Files: `kebab-case.ts`. Tests sit next to the source as `*.test.ts`. Benchmarks are `bench/*.bench.ts`.
- Components: `PascalCase` class names, one per file, and the file name matches the class (`PlayerController.ts`).
- AST node types: `PascalCase` with a `Node` suffix.
- `.grd` identifiers: `snake_case` for sprites, palettes and nodes. `PascalCase` for components, prefabs, artboards and view models.
