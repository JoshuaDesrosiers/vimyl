# Requirements: Export Targets

## Introduction
The Export button turns a project into deployable output. Every target uses the same compiled `GriddleBundle` and runtime, and every target meets the quality bar (fast, everywhere, accessible).

## Requirements

### R1: Export dialog
1. A `dialog` with target choice, artboard choice, scale (for image targets), and options per target. It is fully keyboard-accessible and remembers the last choices per project.
2. Export SHALL run in a worker and report progress, diagnostics and the final sizes.

### R2: Targets
1. **ES module package:** `bundle.grdb` + `scripts.js` (esbuild-bundled, minified, tree-shaken) + `index.js` exporting `mount(el, opts)`, plus `.d.ts` typings for the view models (typed `player.data("Player").hp`).
2. **React component:** generated `HudPlayer.tsx` wrapping `<Griddle />` with typed `data` props.
3. **Web component:** single `<script type="module">` + `<griddle-player>` usage snippet.
4. **Single-file HTML:** everything inlined (runtime, bundle, scripts, Rapier wasm as base64 only if used). Ready to zip for itch.io. Works from `file://`.
5. **Images:** PNG of a frame, an animated GIF/APNG of a timeline, and a spritesheet + JSON (frame rects, tags) of any timeline, at an integer scale.

### R3: Optimization
1. Script bundling SHALL tree-shake unused fx/physics components. Physics is excluded entirely if unused.
2. The bundle SHALL drop editor-only data (layout comments, unused sprites, unused palettes). An option keeps the source `.grd` for modding.
3. The report SHALL show the size per chunk and compare it with the `quality-bar.md` budgets.

### R4: Compatibility & accessibility
1. Exported HTML SHALL include `lang`, a viewport meta tag, the canvas `aria-label`, the a11y mirror, a reduced-motion-aware default, and a noscript message.
2. The single-file HTML SHALL run without COOP/COEP, in sandboxed iframes, and on iOS Safari 16.4+.
3. A smoke test SHALL load every target in Chromium, Firefox and WebKit as part of CI.
