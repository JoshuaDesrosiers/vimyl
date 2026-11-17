# Design: Runtime Player & React Bindings

## Bundle format
`GriddleBundle` is produced by `@griddle/lang` + `@griddle/core` at export:
```ts
interface GriddleBundle {
  v: 1;
  atlas: { w: number; h: number; index: Uint8Array };          // packed sprites
  palettes: Record<string, Uint32Array>;
  artboards: ArtboardData[];                                  // nodes in SoA-ready arrays
  components: { type: string; node: number; fields: unknown[] }[]; // positional fields (schema order)
  timelines: TimelineData[]; machines: MachineData[]; viewModels: ViewModelData[];
  scripts: string[];                                          // module specifiers bundled alongside
  uses: { physics: boolean; fx: string[] };
}
```
It is serialized as a compact binary container: a JSON header plus typed-array blobs. Loading skips the lexer, parser and validator entirely.

## Mount flow
```
mount → pick backend (feature detect) → upload atlas + palettes
      → instantiate scene (core) → await physics if uses.physics
      → a11y mirror → start loop (requestAnimationFrame, fixed-step core)
```
Shared caches (shader programs per GL context, the Rapier module) live in module scope, keyed by context.

## Web component
`class GriddlePlayer extends HTMLElement` with `observedAttributes = ["src","artboard","backend","fit","autoplay"]`. `data-*` attributes are parsed on `attributeChangedCallback`. It uses a shadow DOM containing the canvas and the a11y mirror.

## React
`useEffect` mounts once per `src`/`artboard`. A `useLayoutEffect` diffs the `data` prop shallowly per view model and assigns changed fields. Event props are kept in refs, so callbacks can change without remounting.

## Testing
- Unit: data proxy writes mark dirty; destroy releases everything (leak test with 100 mount/destroy cycles).
- E2E: the web component in a sandboxed iframe on all 3 engines; React SSR render + hydrate.
- Size: `size-limit` config for the core, physics and fx chunks.

## Implementation notes (as built)

### Package layout and API
- `@griddle/runtime` depends on `@griddle/core`, `@griddle/lang`, `@griddle/render` (the **entry**: loaded first) and on `@griddle/physics`, `@griddle/fx`, `@griddle/a11y` (only through dynamic `import()`s listed in `chunks.ts`). The three packages gained `exports` subpaths for the pieces the player imports one by one (`@griddle/fx/hit-flash`, `@griddle/physics/rigid-body`, `@griddle/a11y/attach`, ...), so a bundler makes one chunk per fx or physics component. The root vitest aliases for `@griddle/fx` and `@griddle/physics` match the bare name only, so subpaths resolve through `exports`.
- `mount(target, input, options)` resolves with the `Player` or throws a `MountError` (`.diagnostics`); `tryMount` resolves with `{ ok, player | diagnostics }` and never rejects. `target` is a container (the player makes its canvas inside, sets `position: relative` on a static container and `display: block; margin: 0 auto` on the canvas) or a canvas you made. `options.signal` (an `AbortSignal`) cancels a mount that is still loading; the element and `<Griddle />` use it.
- `Player`: `data(name)` (the view model's own data object: typed through the `VM` generic, writes clamp to `range`, bump the property version and allocate nothing), `setData({ Player: { hp: "50" } })` (names match ignoring case, `-` and `_`; strings are read by the property's type; this is what `data-*` attributes and `MountOptions.data` use), `fire("Player.isHurt")` (path resolved once and cached, so firing every frame allocates nothing), `on("state" | "event" | "diagnostic" | "activate")`, `play`, `pause`, `step` (one fixed step, drawn), `destroy`, and the read-only `settings`, `canvas`, `kind`, `scale`, `playing`, `scene`, `assets`, `backend`, `diagnostics`, `artboard`.
- `scene.emit(name, payload)` is new in `@griddle/core` (the "script-emitted events" of R2): scripts call `this.scene.emit("level-complete", { score })` and the page gets `player.on("event")`.
- `load(input)` takes `.grd` text, a URL (string or `URL`), a `GriddleBundle`, or the bytes of its container; text is told from a URL by a line break or a leading comment/`griddle <version>` header. Text goes through the development compiler (`source.ts`: parse, validate against the schemas of the `scripts` you pass, `buildAssetsData`), which is imported with a dynamic `import()` only for text: a precompiled bundle never loads the lexer, parser or validator (a test counts the chunk requests). `importScript(specifier)` supplies script modules for `.grd` text and for bundles.
- The host (`host.ts`): `PlayerHost` lists everything the player needs from the page (loop and clock, visibility, DPR, canvas, backend, resize observation, input target, timers). `browserHost()` feature-detects each; `options.host` replaces any member (embedders, tests with fakes).

### The bundle
- **Deviation from the design.** `GriddleBundle` holds the **AST of the runtime half of the file** (`artboard`, `viewmodel`, `prefab`, `timeline`, `machine` declarations, every source position replaced by the zero span), the packed `RenderAssetsData`, the **schemas of every component the scene uses (built-in and script)**, the script specifiers, and per artboard `{ name, width, height, label, uses: { physics, deterministic, fx[], a11y } }` worked out at export. The design's struct-of-arrays nodes and positional component fields would have needed a second scene loader next to `loadScene`; the AST path reuses it unchanged, skips lexing, parsing and validation (the stated purpose), and costs 0.5 ms to decode for the reference HUD. Because the schemas are in the bundle, the player never imports `BUILTIN_SCHEMAS`.
- The container (`container.ts`) is `GRDB`, a version byte, a byte-order flag, a JSON header and 8-aligned blobs. The header is `{ "t": tree, "g": [[path, tag], ...] }`: typed arrays and the numbers JSON cannot hold (`-0`, `NaN`, infinities) are `null` in the tree and put back from `g`. A reviver was the first design and made decoding six times slower (2.4 ms for the HUD against 0.4 ms). Typed arrays are views over the input when aligned and copies when not. Decoding never throws; `g` is followed only through properties the parsed tree really has (no `__proto__`, no inherited names), checked by tests.
- `checkBundle` checks the shape (version, atlas, palettes, schemas, artboards) and names what is wrong (`runtime/bundle-format`, `-version`, `-endian`, `-corrupt`); deep contents are not walked, `loadScene` reports what it cannot use and any exception becomes `runtime/mount-failed`.

### Machines read the pointer and assistive technology (gap from `a11y-runtime`)
- `.grd` gained `<node>.hovered`, `<node>.pressed`, `<node>.focused` in machine `when` conditions (`grd-language` R11.3, R11.4, task 11): ordinary paths to the parser and printer, a boolean to the validator (`grd/expr-unknown-node`, `grd/expr-input-context`).
- `@griddle/core`: `Scene.nodeInputs` (a `NodeInputSource`, which `@griddle/a11y`'s `NodeInputs` already is), and `loadScene` compiles such a path into a closure that reads it each tick (a view model of the same name wins; an unknown node is a `core/unknown-path` warning and reads false; a slot reused by another node reads false). `PathResolver.input` is the hook in `compileExpr`.
- The player sets `scene.nodeInputs = a11y.inputs`, so the mirror elements' pointer events and Enter/Space/screen-reader/switch activation write what machines read, once per frame (`pressed` is kept for a whole frame by `NodeInputs`). Only nodes that have an `Accessible` control role are hit-tested (the mirror is the hit test, as `a11y-runtime` decided); with `a11y: false` nothing writes them and conditions read false.

### Frame loop and allocation
- The player has its own `FrameLoop` (`frame-loop.ts`) instead of core's `GameLoop`. A `dt` that is computed (`(t - last) / 1000`) is a new heap number every frame (16 bytes) once it crosses a call V8 does not inline. When the frame time is a display's (30, 60, 75, 90, 120, 144 Hz, within 0.4 ms) the loop passes that rate's constant, which crosses calls for free. A 59.94 Hz screen therefore gets exactly one fixed step per frame and no doubled step every few seconds; any other frame time is passed as measured and costs one number. `alloc.test.ts` checks 0 bytes over 5000 frames of the real loop callback, `advance`, `a11y.update()` and the render, with a page writing view model values and firing triggers every frame. The timestamp `requestAnimationFrame` hands over is the browser's own allocation and is not counted.
- Time: a whole frame (loop callback, advance, a11y update, render with 4 post passes, 50 nodes) is 0.008 ms on the WebGL2 fake and 0.08 ms on the Canvas2D fake (budget 0.3 ms; `runtime-budget.test.ts`, `bench/runtime.bench.ts`). These are Griddle's own JavaScript; the browsers run the same code in `e2e/runtime-player.spec.ts`.

### Fit and layout
`planFit` (`fit.ts`) turns the container box (`getBoundingClientRect`, fractional), the DPR and the camera's view size into the CSS size, the whole scale and the layout the renderer and the mirror use. `integer` makes the canvas exactly `w * scale` x `h * scale` device pixels (CSS size = that over the DPR); `contain` fills the container and the artboard sits centered at the same scale; `fixed` takes `scale`. A container with no width gives scale 1; one with no height is as tall as the canvas. Device pixels are rounded like the backing store, and a property test shows a canvas sized by the plan measures back to the same scale (no shrinking loop when the container grows with its canvas, also at 125%). A resize that changes nothing touches nothing (setting a canvas size clears it); a paused player redraws and updates the mirror at once.

### Sharing, destroying, context loss
- **Deviation from R2.3 / the design's "shader programs per GL context".** A WebGL object belongs to its context, and `Backend.dispose()` gives the context back (`WEBGL_lose_context`) so a page can make many players, so a program cache keyed by context would never be hit. What is shared across players is everything above the context: each lazy chunk and each fx/physics component is imported once per page (`chunk()`; a failed import is forgotten so the next player retries), Rapier is loaded once (`ensurePhysics`, one load for any number of players, also through your own `loader`), the WebGL2 probe and the post-pass registry are module-level. Tests: three players import each chunk once; three HUD players call the Rapier loader once; in browsers a scene with physics requests the Rapier chunk once for three players.
- `destroy()` stops the loop, disconnects the resize observer, detaches the input listeners, disposes the a11y layer (mirror, listeners, pause watcher), the backend (every GL object deleted, context given back), the Rapier world and the scene, and removes a canvas the player made. A canvas you pass stays in the page, but a WebGL2 canvas whose context was given back cannot get another: mounting on it again is `runtime/canvas-reused` (pass a container, as `<griddle-player>` and `<Griddle />` do). 100 mount/destroy cycles leave no canvas, listener, observer, timer, GPU object or DOM node (`player.test.ts`), 20 cycles in each browser leave no canvas or mirror (`e2e`).
- A lost WebGL2 context that does not come back within `CONTEXT_GRACE_MS` (3 s) is replaced: the player makes a new canvas, switches to Canvas2D, re-attaches accessibility with the same settings and records `runtime/context-lost`; one that comes back needs nothing.
- WebKit counts a context until its canvas is collected, so after 16 players in a row it logs "too many active WebGL contexts, the oldest will be lost" about contexts that are already destroyed; Chromium and Firefox do not. Nothing live is lost; the e2e test asserts the absence of the warning on the two engines that do not log it.

### Web component and React
- `<griddle-player>` (`element.ts`, a side-effect import: `@griddle/runtime/element`) keeps its canvas and the a11y mirror in a shadow root. Attributes `src`, `artboard`, `backend`, `fit`, `scale`, `a11y="off"` restart it (several changes in a turn make one mount); `autoplay` plays or pauses. `data-<viewmodel>-<property>` set values at mount and are written again when they change (a `MutationObserver`, because `observedAttributes` cannot be a pattern). Events (bubbling, composed): `griddle-ready`, `griddle-state`, `griddle-event`, `griddle-error`. Properties: `player`, `bundle`, `scripts`, `whenReady()`.
- `<Griddle />` (`@griddle/react`): `src`, `artboard`, `data`, `onState`, `onEvent`, `onError`, `onReady`, `backend`, `fit`, `scale`, `autoplay`, `a11y`, `scripts`, `importScript`, `width`, `height`, `className`, `style`, and a ref with the player. It mounts in `useEffect` for `[src, artboard, backend, fit, scale]` (a string or `URL` by value, a bundle by identity), diffs `data` per view model and field into `player.setData` in a layout effect (an isomorphic one: no server warning) and applies what changed while it was loading when the player is ready. Callbacks are read through a ref. On the server it is an empty `<div data-griddle>` with the size. StrictMode's mount, unmount, mount ends with one live player (the first mount is aborted with its signal).
- `MountOptions.data` and `setData` write values and then `scene.settle()` at mount, so the first frame already shows them (bindings otherwise wait for the first `advance`).

### Size (task 9; the budget is the owner's to decide)
`size.test.ts` measures every piece as an ES2022 module, minified and gzipped (Rapier's wasm excluded), and prints the table. Measured: **entry (engine + renderer + player) 31.04 kB**, accessibility 10.56 kB, fx shared state 2.64 kB plus 0.1 to 0.8 kB per component (all twelve: 3.9 kB), physics world and loader 3.58 kB plus 0.9 to 2.8 kB per component (all nine: 12.9 kB), the `.grd` compiler 21.15 kB (development only), `<griddle-player>` +1.12 kB, **85.8 kB for every piece together**. The entry is `@griddle/core` 14.19 kB + `@griddle/render` 11.00 kB + 5.8 kB of player: it cannot meet the 25 kB of `quality-bar.md` and nothing was cut to try. The assertions are the measured values plus 5% in one `BUDGET` constant with `// TODO(owner): runtime budget pending decision (25 kB in quality-bar.md)`. `@griddle/core`'s own share rose from 14 to 14.5 kB (node input conditions, `scene.emit`, `scene.nodeInputs`; 14.19 kB measured), also marked as the owner's decision. The design's `size-limit` dependency was not added: every package here measures with esbuild in a vitest test, and so does this one.

### Testing
- Node (`unit`): container (properties: round trip of trees with `-0`, `NaN`, hostile keys and every typed array kind, at any byte offset; every truncation and any byte edit is a value; hostile paths and offsets rejected), bundle (compile, encode, decode identity for generated scenes; damage), `load` (every input, URL by fake fetch, never rejects), `planFit` (properties), `FrameLoop`, the player on a fake page (mount, API, destroy, leaks, node inputs through the mirror, input and pointer mapping, shared chunks, failed chunk, context loss, fit, fractional DPR), the element and `<Griddle />` (happy-dom, with the player replaced; SSR string and hydration), `codes` (declared and emitted diagnostic codes agree), `size`.
- `perf`: `alloc.test.ts` (0 bytes in steady state), `runtime-budget.test.ts` (frame time).
- Browsers (`e2e/runtime-player.spec.ts`, Chromium, Firefox and WebKit, 75 tests): mount by URL on WebGL2 and on forced Canvas2D, the development path, data/trigger/hover reaching machine and mirror, fit and contain, 125% DPR, identical pixels on both backends, chunk requests (no Rapier, physics or unused fx for a plain scene; Rapier once for three players), a failing Rapier chunk, a missing bundle, `<griddle-player>` in `<iframe sandbox="allow-scripts">` (opaque origin, no storage, no isolation), React SSR markup, hydration without a mismatch, `data` diffed into the same canvas, unmount.

### Deviations
1. The bundle holds the scene AST with zeroed positions instead of positional component arrays (above).
2. R2.3: what is shared is the chunk cache, Rapier, the probe and the post-pass registry, not GL programs (above).
3. `size-limit` is replaced by an esbuild size test; the budget is a placeholder pending the owner (above).
4. `FrameLoop` replaces `GameLoop` in the player so that a steady frame allocates nothing (above).
5. `@griddle/core` changed: node input conditions in machines, `Scene.nodeInputs`, `Scene.emit`/`onEvent`, `PathResolver.input`; its size share is 14.5 kB. `@griddle/lang`: `NODE_INPUTS`, two diagnostic codes, the validator rule, the spec (first, as the roadmap asks).
6. `@griddle/a11y`: `holdToToggleTarget` removed only one of the two wrappers when the same listener served two event types (`pointerup` and `pointercancel` in `InputState.attach`), leaving a listener behind after `destroy`; fixed with a test. `@griddle/fx`, `@griddle/physics`, `@griddle/a11y` gained `exports` subpaths.
7. `player.settings` is `null` with `a11y: false`, and then pointer states are never written.
8. The `src` of the element and `<Griddle />` is a URL (or, for React, any `LoadInput`); inline `.grd` text works through `load` and `mount`, and through `Griddle`'s `src`, but the element reads only the attribute.
