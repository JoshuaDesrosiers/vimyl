# Griddle

**Draw it, animate it, wire it, ship it. Pixel by pixel.**

Griddle is an IDE and engine for pixel art and small canvases. It combines Rive-style motion (artboards, timelines, state machines, data binding) with a Unity-style component system: TypeScript components with serialized `@field`s, prefabs, Rapier physics, effects, cameras and post-processing. Output runs anywhere on the web, from a single animated HUD widget up to a small game.

> Built for Kiroween 2026 (Frankenstein category).

Design reference: open [design/mockup.html](design/mockup.html) in a browser. It is interactive: paint in place, swap palettes, add components, and press Play for a small platformer.

## Griddle Markup (`.grd`)

Everything saves to a readable text format. Sprites are drawn as character grids, and components list only the fields you changed:

```grd
sprite ghost at 10,42 {
  PlayerController { }
  RigidBody { }
  BoxCollider { width: 10  height: 11  offsetX: 1  offsetY: 1 }
  HitFlash { }
}
```

Components are TypeScript classes:

```ts
export class PlayerController extends Component {
  @field({ min: 0, max: 200 }) speed = 48;
  @field({ min: 0 }) jumpVelocity = 120;
  update(dt: number) { /* ... */ }
}
```

Full example: [examples/hud.grd](examples/hud.grd) and [examples/scripts/](examples/scripts/). Language spec: [.kiro/specs/grd-language/](.kiro/specs/grd-language/).

## Quality bar

Fast, works everywhere, accessible. See [.kiro/steering/quality-bar.md](.kiro/steering/quality-bar.md):
- Rendering: WebGL2 with a Canvas2D fallback, palette-indexed atlas, one draw call per artboard, native-res post passes.
- Physics: Rapier wasm, lazy-loaded, no SharedArrayBuffer needed.
- Accessibility: WCAG 2.2 AA in the editor; reduced-motion and flash-safety enforced in the runtime.

## Packages

| Path | Description |
|------|-------------|
| `packages/lang` | `.grd` parser, validator, printer |
| `packages/core` | scene graph, components, timelines, machines, bindings |
| `packages/render` | WebGL2 + Canvas2D backends |
| `packages/physics` | Rapier adapter: `RigidBody`, colliders, joints, `KinematicMover` |
| `packages/fx` | effects, cameras, post-processing |
| `packages/a11y` | accessible DOM mirror, motion and flash guards |
| `packages/runtime` | player API, `<griddle-player>` |
| `packages/react` | `<Griddle />` |
| `apps/editor` | the IDE |
| `apps/demo` | showcase |

Roadmap and spec order: [.kiro/steering/roadmap.md](.kiro/steering/roadmap.md).

## Development

```bash
pnpm install
pnpm test        # unit tests, then the timing- and allocation-sensitive ones, one file at a time
pnpm typecheck
pnpm bench
pnpm e2e         # browser tests (Playwright)
pnpm dev:editor
```

## Author

Joshua Desrosiers

## License

MIT © 2026 Joshua Desrosiers
