---
inclusion: always
---

# Quality Bar: Fast, Everywhere, Accessible

Every feature is judged on three questions. Answer all three in each design doc and PR description.
1. **Is this as fast as it can be?**
2. **Will this work everywhere?**
3. **Can everyone use it?**

Build real, working items. No stubs left behind, no "TODO: optimize later".

---

## 1. Performance

### Budgets (enforced by `pnpm bench` and size checks in CI)
| What | Budget |
|---|---|
| `@griddle/runtime` entry (core engine, renderer, player) | ≤ 40 kB min+gz (owner decision 2026-11-17; was 25 kB) |
| `@griddle/a11y` layer (lazy-loaded) | ≤ 12 kB min+gz |
| `@griddle/physics` (Rapier wrapper, excluding wasm) | ≤ 6 kB min+gz; wasm lazy-loaded only if the scene has physics components |
| Frame CPU per artboard (96×64, 50 nodes, 4 post passes) | ≤ 1.5 ms on a mid-range phone, ≤ 0.3 ms desktop |
| Steady-state allocations per frame | **0** (verify with a heap snapshot test) |
| Runtime time-to-first-frame (cached) | ≤ 100 ms after module load |
| Editor input-to-paint latency (pencil stroke) | ≤ 16 ms |
| Editor cold load | ≤ 2 s on a 4G mid-range laptop |

### Architecture rules
- **Render at native resolution, upscale once.** Draw the artboard into a native-size target, then do one nearest-neighbor blit at an integer scale. Never draw at screen resolution.
- **WebGL2 is the primary backend.** Sprites live in one **palette-indexed atlas** (R8 index texture + palette LUT texture):
  - one draw call per artboard (instanced quads);
  - palette swaps, palette presets and `PaletteLock` cost one LUT upload;
  - painting a pixel is one `texSubImage2D` texel.
- **Post-processing runs as fragment passes on the native-res framebuffer** (6k pixels: effectively free). Ping-pong two small FBOs. No `getImageData` in the runtime.
- **Canvas2D fallback backend** behind the same interface, used when WebGL2 is unavailable or the context is lost. Post effects there run on a `Uint32Array` view, reusing buffers.
- **Fixed timestep 60 Hz** with an accumulator for physics and scripts. Render snaps to whole pixels with no interpolation, so motion stays crisp.
- **Data-oriented hot paths.** Use typed arrays for transforms and particles, and object pools for spawned prefabs and particles. No closures created per frame, no `Array.prototype.filter` in loops.
- **Dirty flags everywhere.** Bindings, text layout and nine-slice geometry recompute only when inputs change.
- **Editor:** virtualize long lists (hierarchy, timeline). Re-render only the panels whose data changed (fine-grained signals, not whole-tree re-renders). Heavy work (TS transpile, `.grd` parse of big files, PNG/Aseprite import) runs in Web Workers.
- **Scripts:** in exported games, component scripts compile to plain ES modules bundled with the runtime. That's zero sandbox overhead because it's the author's own code. In the editor, the playable scene runs inside a sandboxed `<iframe sandbox="allow-scripts">` with the same runtime. The editor talks to it with `postMessage` for edits, never per frame.
- Measure before and after any optimization. Benchmarks live in `bench/` and run in CI on every PR to `packages/*`.

### Is the mockup fast?
`design/mockup.html` is a design reference, **not** the performance model. It uses Canvas2D, `getImageData` post-fx and whole-panel DOM re-renders. That's fine for one 96×64 scene, but it is not the shipping architecture above.

---

## 2. Compatibility ("works everywhere")

### Targets
- Last 2 versions of Chrome, Edge, Firefox and Safari. iOS Safari 16.4+. Android Chrome.
- Mouse, touch, pen, keyboard and gamepad.
- High-DPI and **fractional DPR** (Windows 125%/150%): the backing store matches device pixels, and the integer scale is computed in device pixels.
- Embedded contexts: itch.io iframes, CodePen, Notion embeds, Electron/Tauri webviews.

### Rules
- **No hard dependency on SharedArrayBuffer / COOP+COEP.** It breaks itch.io and most hosts. Use `@dimforge/rapier2d-compat` (wasm embedded, no bundler config, single-threaded).
- WebAssembly, WebGL2 and ES2020 are baseline. Everything else is feature-detected with a fallback: OffscreenCanvas, WebGPU (future backend), Gamepad, Pointer Lock, Fullscreen, `Symbol.metadata`.
- Handle WebGL context loss: rebuild the atlas from source data and continue.
- Pause on `visibilitychange`, and clamp `dt` after tab switches.
- No user-agent sniffing. Detect features.
- Export targets: ES module, React component, Web Component (`<griddle-player>`), single-file HTML (itch.io-ready zip), and a static PNG/GIF/spritesheet export of any timeline.
- CI runs the runtime test suite in Chromium, Firefox and WebKit (Playwright), including a Canvas2D-forced run.

---

## 3. Accessibility

### Editor: WCAG 2.2 AA
- Everything is keyboard-operable:
  - Hierarchy is an ARIA `tree` with arrow keys and roving tabindex.
  - Tabs are `tablist`s and the component menu is a `menu`.
  - Canvas tools work with arrow-key cursor + Space to paint.
- Visible focus everywhere (1px dashed white, 2px offset). Never remove outlines.
- Text contrast ≥ 4.5:1, UI contrast ≥ 3:1. Accent colors are pre-checked against `#000`. Re-check any new one.
- Color is never the only signal: categories have text labels, types have glyphs (`#`, `?`, `$`), and states have names.
- Screen reader announcements (polite live region) for state changes, play/stop, errors and saves.
- `prefers-reduced-motion`: no marching ants, no blinking pips, no camera shake in preview.
- Respect browser zoom up to 200% without losing function.

### Runtime and exported content
- **No flashing above 3 times per second** (WCAG 2.3.1). `HitFlash`, blink timelines and particles are clamped by the runtime. Strobes become one solid flash.
- **`prefers-reduced-motion` is honored by default.** CameraShake, screen flashes and post scanline flicker are disabled. Each component exposes `respectReducedMotion` (default `true`).
- **Accessible UI layer.** Nodes with a `role` (button, progressbar, text, dialog) are mirrored into a hidden DOM tree with real elements and ARIA values. For example, `hp_fill` becomes `role="progressbar" aria-valuenow`. Bound text goes into live regions where marked `announce`.
- Games: remappable input map, pause on blur, adjustable game speed, a high-contrast palette preset generated per project, and a colorblind-simulation preview in the editor.
- Canvas elements get `role="img"` or `application` plus `aria-label`, and keyboard focus.

### Definition of done (every task)
- [ ] Meets the perf budgets (bench numbers in the PR).
- [ ] Passes the cross-browser suite (Chromium, Firefox, WebKit, Canvas2D fallback).
- [ ] Keyboard and screen-reader pass for any UI. Reduced-motion and flash rules hold.
- [ ] Property-based tests for the core logic, with fuzz/round-trip where data is serialized.
