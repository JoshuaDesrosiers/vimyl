# Design: Effects, Behaviours, Cameras & Post-processing

## Components (all `@field` based; defaults match `design/mockup.html`)
| Component | Fields (default) |
|---|---|
| HitFlash | color (r), frames (4, 1 to 10), respectReducedMotion (true) |
| ParticleBurst | count (8, 1 to 64), color (y), speed (40), life (0.5), gravity (150) |
| Lifetime | seconds (5), blinkLast (1), respectReducedMotion (true) |
| SineMotion | speedX (-30), amplitude (3), frequency (2) |
| Camera | width (96), height (64), pixelSnap (true), background (k) |
| CameraFollow | target (node), deadzone (8), bounds (list of 4 numbers, empty = none) |
| CameraShake | amplitude (2), decay (10), respectReducedMotion (true) |
| Scanlines | strength (0.25) |
| DitherVignette | radius (0.7), softness (0.6) |
| PaletteLock | palette (artboard) |
| Outline | color (p) |

## Particles
A global pool per artboard: `Float32Array` x, y, vx, vy, life + `Uint8Array` palette index, capacity 2048 (grows by doubling, never shrinks). Particles render as instances in the same draw call as sprites.

## Post passes
Each post component owns a `@griddle/render` `PostPass` (`{ name, uniforms(): Int32Array }`; the GLSL and the CPU twin live in `registerPostPass`, see `render-backends`) and fills it from its fields. The camera collects enabled passes in order and hands them to the backend.

## Flash guard
`FlashGuard` tracks the last flash start per node and per full-screen region. `HitFlash.play()` and blink timelines ask the guard. It refuses starts that would exceed 3 per second. Reduced motion is read once and kept up to date via the media query `change` event.

## Testing
- Property: for any call pattern of `HitFlash.play()`, flash starts per 1 s window ≤ 3.
- Golden: each post pass matches pixel-for-pixel across backends on fixtures.
- Bench: 500 particles + 4 passes.

## Implementation notes (as built)

### Package layout and API
- `@griddle/fx` depends on `@griddle/core`, `@griddle/lang` and `@griddle/render` (and on `@griddle/physics` in tests only, for `examples/hud.grd`) and has `"sideEffects": false`. Each component is a file of its own, declared with `fields(Class, table)` in a `static {}` block (`fields` was added to `@griddle/core`, the programmatic form of `@field`; `@griddle/physics` re-exports it). A bundle that imports one component leaves the others out (`size.test.ts`).
- `fxOf(scene)` returns the scene's `FxState` (made on first use, kept in a `WeakMap`). It holds everything the components share and implements `RenderFx`, the interface `SceneRenderer` draws effects with. A host calls `fxOf(scene).bind(renderer)` once and passes `fx.passes()` to `renderer.render` every frame. Without a bound renderer all components still run (headless tests), they just are not drawn.
- `registerFx(registry)` / `fxComponents` / `FX_COMPONENTS` register the twelve components, like `registerPhysics`.
- `FlashGuard` and `ReducedMotion` live here (task 1) and are what `a11y-runtime` task 5 shares: `@griddle/a11y` imports them and exposes the setting as `player.settings.reducedMotion`. `FxState.guard` and `FxState.motion` are replaceable, so one guard and one watcher serve a whole player.

### Rendering contract (`@griddle/render`)
`SceneRenderer.fx` is a `RenderFx`: `tintColor(slot)` (a hit flash draws the sprite as one `MASK` silhouette in that palette color), `shakeX/shakeY` (whole pixels added to the view of the scene camera only) and `overlay(list, ox, oy)` (particles, appended to the draw list as solid 1x1 instances after the nodes, so they leave in the same draw call). Per-node effect data is in typed arrays indexed by the node's slot, not in core: the engine core is 13.9 kB of its 14 kB and cannot carry rendering state. `SceneRenderer.draw(scene, cam)` takes the camera node, which is how extra cameras render, and `render` sizes the frame from the scene camera node (`Camera.width` x `Camera.height`; the artboard size when there is no `Camera`).

### Behavior decisions
- **DamageTrail is not built in (owner decision, round 2 design feedback).** It was a built-in component with a `RenderFx.trail` drawing hook. It is now a demo script, `examples/scripts/DamageTrail.ts` (`@field hold`, `rate`, `player`), that moves the view model prop `Player.trail` toward `Player.hp`. A second progress node, `hp_trail` (the `trail` sprite, palette char `r`), bound to `Player.trail / 100` and placed before `hp_fill` inside `hp_bar`, draws the red segment behind the fill, so the picture is the same as before. Removed: the component, its registration and `@griddle/fx/damage-trail` export, its schema in `BUILTIN_SCHEMAS`, `FxState.setTrail/clearTrail/trailFrac/trailChar`, and `RenderFx.trail` with its call in the renderer (which frees bytes of the render budget). The golden hash of the `effects` scene changed because that scene no longer has a trail; its progress node stays. Under reduced motion the hp bar and its trail remain the cue (see HitFlash).
- **HitFlash** counts frames (the tint is removed at the first `lateUpdate` that is `frames` frames after the start), starts through the guard (3 starts a second, at least 334 ms apart; `FlashGuard(3, 1000, 334)`), and is one steady solid tint, never a strobe. Under reduced motion with `respectReducedMotion` it does not start at all (the design decision: a flash is the cue reduced-motion players asked not to get; the hp bar and its trail still tell them).
- **Lifetime** blinks by toggling the node's `visible` flag in 250 ms phases (4 changes, 2 flashes a second). Each hidden phase starts only if the guard allows it; otherwise the node stays shown. Under reduced motion it does not blink. A pooled instance gets its full life again (`start` runs on every spawn).
- **ParticleBurst** emits 1 to 64 particles from the center of the node (the sprite size comes from the render assets) into the scene's pool: `Float32Array` x, y, vx, vy, life, gravity and a `Uint8Array` color char, capacity 2048, doubling, never shrinking. Particles step at a fixed 60 Hz from `time.now`, once however many places ask (`FxState.tick`: a burst, the renderer, a test), up to 10 s of catching up; they outlive their node. They do not blink at the end of their life (the mockup's blink would be a 4 Hz flash).
- **Random numbers** of effects come from `Rng` (xorshift32 in a typed array, seedable: `fx.rng.seed(n)`), not `@griddle/core`'s `rand`, whose results are boxed on every call.
- **Camera.** The first `camera` node of the artboard is the scene camera (`@griddle/core`'s loader used to adopt every camera node and free the one before; it now adopts the first and leaves later ones in the tree). Its `Camera` component sets the node's size and the frame's clear color (`background` is a palette char resolved through the LUT every frame, so a palette preset recolors it). `pixelSnap` makes `CameraFollow` write whole pixels; the renderer always draws whole pixels.
- **Extra cameras** (`camera` nodes after the first, with a `Camera` component) render into a `CameraTarget` (`renderCameraTargets(fx)`): a `width x height` `Uint32Array`, with the node's position as the scroll, its `background` and its own post effects. They are rendered on the CPU with the Canvas2D rasterizer and passes whatever backend the main view uses, so a target equals what a backend draws for the same view (tested byte for byte). A host shows the pixels in a canvas of its own; compositing a target into the main WebGL2 frame would need a backend extension that `render-backends` does not have. A `camera` node has no `at` in `.grd` (the grammar is `camera IDENT`), so extra cameras are moved by scripts, `CameraFollow` or timelines.
- **CameraFollow** moves the camera just far enough that the target's center is within `deadzone` px of the view center, then clamps the whole view into `bounds` (`[minX, minY, maxX, maxY]`; a world smaller than the view pins the camera to its top-left corner).
- **CameraShake** keeps a strength in px: `kick(strength = amplitude)` raises it, each frame it falls by `decay` px per second, and the view moves by a random whole-pixel offset up to the rounded strength in each direction. Only the scene camera shakes. Reduced motion zeroes it at once.
- **Post effects.** `Scanlines`, `DitherVignette`, `PaletteLock` and `Outline` extend `PostEffect` and own the render package's `ScanlinesPass` etc. `fx.passes()` walks the scene camera's components, fills the passes of the enabled ones in component order and returns a reused array; disabling a component leaves its pass out and compiles nothing (test on the WebGL2 fake: no `createProgram`). Fields are copied into the pass only when they changed. `DitherVignette` fades to `assets.darkest`, `PaletteLock` locks to the palette of that name (`artboard` is the first palette) and reports `fx/unknown-palette` once for a name the file does not declare, `Outline` uses the camera's clear color as background and reports `fx/unknown-color` once.
- **Schemas.** `BUILTIN_SCHEMAS` gained the fields the design lists but the mockup did not have: `respectReducedMotion` (HitFlash, Lifetime, CameraShake), `ParticleBurst.gravity`, `CameraFollow.bounds`, and ranges (frames 1 to 10, count 1 to 64, strength 0 to 1, ...). The `.grd` syntax did not change.

### Zero allocation
Every steady-state frame allocates nothing (`alloc.test.ts`: all effects at once with rendering, 512 live particles, and a pooled prefab with Lifetime, SineMotion and HitFlash recycled forever). Getting there needed the habits of `physics-rapier`: numbers cross calls and live between objects in typed arrays (burst parameters, the clear color, the particle clock), a number copied from one object to another is written only when it changed, and `FlashGuard.requestClock` reads the time itself. Three allocation sources were found and fixed in the packages below on the way: see the notes in `engine-components` and `render-backends`.

### Budgets as measured
- Frame, 96x64 scene with 50 nodes and the 4 passes of the render budget, with 500 live particles: Canvas2D 0.15 ms (0.08 ms without particles: +0.07 ms), WebGL2 JavaScript side 0.02 ms (+0.01 ms). Budget: +0.3 ms. An extra camera (48x32 with Scanlines): 0.05 ms.
- Size: a game that flashes sprites and shakes the camera ships 3.2 kB min+gz of fx; the whole package is 6.4 kB; `Scanlines` alone is 0.2 kB.

### Testing
`packages/fx/src/*.test.ts` run in the `unit` vitest project; `alloc.test.ts` and `fx-budget.test.ts` in `perf`. Property tests: flash starts per region per second at most 3 and at least 334 ms apart for any call pattern (guard, `HitFlash` and `Lifetime`), `CameraFollow` keeps the target within the deadzone and the view within the bounds, shake never exceeds the amplitude, particle counts, the same seed gives the same burst, and serialize -> `.grd` -> parse -> deserialize is the identity for every fx schema. Golden scenes (`test-scenes.ts`: effects, post-stack, follow-shake) have hashes in `test/golden/expected.json`; the post stack of components equals the render package's hand-built passes pixel for pixel. `e2e/fx.spec.ts` renders the same scenes on WebGL2 and Canvas2D and requires byte equality and the same hashes (Chromium, Firefox, WebKit and Edge pass), and drives `prefers-reduced-motion` through Playwright's media emulation. `hud.test.ts` plays `examples/hud.grd` with its scripts on the real physics and fx. Update the golden hashes after a deliberate change with `GRIDDLE_UPDATE_GOLDEN=1 pnpm test:unit -- fx/src/golden`.

### Deviations
1. `PostPass` carries `name` and integer `uniforms()` (the render package's as-built interface), not `glsl`/`cpu`/`Float32Array`.
2. HitFlash does nothing under reduced motion (see above); the other reduced-motion components expose the same field.
3. Extra cameras render on the CPU into pixel buffers instead of into backend render targets (see above).
4. `FlashGuard` and the reduced-motion watcher are implemented here; `a11y-runtime` reuses them.
5. `@griddle/core`: `adoptCamera` is called for the first camera node only; `allComponents` and `Dispatcher.runnable` were removed (tests only) to make room in the size budget; `fields` was added. `@griddle/render`: `RenderFx`, `draw(scene, cam)`, the frame size from the camera node.

