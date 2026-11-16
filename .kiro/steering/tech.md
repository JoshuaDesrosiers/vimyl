---
inclusion: always
---

# Tech Stack & Conventions

## Stack
- **Language:** TypeScript 5.6+ (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), using TC39 standard decorators (`@field`).
- **Monorepo:** pnpm workspaces (`packages/*`, `apps/*`).
- **Editor app:** Vite + React 18. Fine-grained state with signals (`@preact/signals-react`), so panels re-render only on change.
- **Physics:** Rapier via `@dimforge/rapier2d-compat` (wasm embedded, no SharedArrayBuffer). Lazy-loaded.
- **Rendering:** WebGL2 primary, Canvas2D fallback, behind one `Backend` interface.
- **Script transpile (editor):** `esbuild-wasm` in a Web Worker.
- **Tests:** Vitest + fast-check (property-based), Playwright (Chromium, Firefox, WebKit), plus benchmarks in `bench/`.
- **Node:** 22+.

## Package boundaries (dependencies flow downward only)
```
@griddle/lang      .grd lexer, parser, AST, validator, printer. Pure, no DOM.
@griddle/core      scene graph, components base, timelines, machines, bindings, fixed-step loop. No rendering, no DOM.
@griddle/render    Backend interface + WebGL2 + Canvas2D backends, atlas, palette LUT, post passes.
@griddle/physics   Rapier adapter: RigidBody/Collider components, world sync, debug draw. Lazy wasm.
@griddle/fx        effects, behaviours, camera and post-processing components.
@griddle/a11y      DOM mirror for role-bearing nodes, reduced-motion and flash guards.
@griddle/runtime   assembles core + render + a11y (+ physics/fx on demand); player API; <griddle-player>.
@griddle/react     <Griddle /> wrapper. No logic duplication.
apps/editor        the IDE (design/mockup.html is the reference)
apps/demo          HUD + platformer showcase
```

## Components
- Base class `Component` with lifecycle: `awake`, `start`, `update(dt)`, `fixedUpdate(dt)`, `lateUpdate(dt)`, `onEnable`, `onDisable`, `onDestroy`, `onCollisionEnter/Exit`, `onTriggerEnter/Exit`.
- `@field(opts?)` registers serializable metadata on the class: type (number, int, bool, text, enum, color, node, prefab, data, asset, vec2, list), plus min, max, step, options and tooltip. The inspector is generated from this metadata. Nothing is hand-built per component.
- **Serialization writes only non-default values** to `.grd`. Unknown fields are kept (forward compatible) and shown as warnings.
- Built-in components use the same `@field` system as user scripts.
- Execution order: script `update` → state machines → timelines → bindings → `lateUpdate` → render. Physics steps inside `fixedUpdate` at 60 Hz.

## Code rules
- Pure functions for parsing, validation, machine stepping and serialization. Side effects only in backends, the editor and adapters.
- Errors in `.grd` and scripts are values (`Diagnostic[]` with spans), never thrown at users.
- No `any`. Discriminated unions with a `kind` field for AST and node types.
- Hot paths follow `quality-bar.md`: no per-frame allocation, typed arrays, pools.
- Every public API has a doc comment and an example.

## Testing rules
- `.grd`: `parse(print(ast))` equals `ast`; the printer is idempotent; mutated sources never crash the parser.
- Serialization: for all component field schemas and values, serialize → parse → deserialize is the identity.
- State machines: any input sequence keeps the machine in a declared state.
- Nine-slice: output size always equals the requested size, and corners are never scaled.
- Physics adapter: a body at rest on a fixed collider stays put across 10k steps (no drift). Pixel snapping never skips a pixel row when falling at ≤ 1 px/step.
- Renderer: golden-image tests comparing WebGL2 and Canvas2D output pixel-for-pixel.
- A11y: axe-core on the editor, keyboard-only Playwright journeys, and a flash-rate guard test.
