# Requirements: Demo Showcase

## Introduction
`apps/demo` is the public showcase used in the hackathon video and blog post. **It is a component proof of concept, not a game** (owner decision 2026-11-17): it proves that a pixel-art UI component authored in Griddle drops into a normal web page, binds to the page's data, resizes and restyles itself from that data, and stays fast and accessible. The engine's game features (physics, spawning) stay in `examples/` but are not the demo.

## Requirements

### R1: Pages
1. **Landing page:** a hero with live pixel components bound to page controls:
   - a **button** (`size fit` nine-slice) whose label comes from a text input: typing makes the button grow and shrink pixel-perfectly; hover, press and focus states come from its state machine; clicking it fires a view model trigger the page listens to;
   - the HUD **health bar** with its damage trail, driven by an hp slider and a Hit button;
   - a **toggle/checkbox** and a **tag/badge** row (fit-to-text) bound to page state.
2. A **re-skin** row cycling palette presets and opacity/blend looks on all of them at once.
3. A **source side-by-side**: the `.grd` of the button next to the result, editable in place (text changes reflow the button).
4. **Embed page:** the same button used three ways (React, web component, plain ESM) to prove portability.

### R2: Content
1. All components live in `examples/components.grd` (button, health bar, toggle, badge), with bitmap fonts only. The pages follow the 1-bit + accent design system.
2. The button is keyboard-operable and announced as a button with its current label (the a11y layer), and its size follows the label with no layout shift of the page around it beyond its own box.
3. No game page. (`examples/hud.grd` keeps the platformer for the editor's sample project.)

### R3: Quality
1. Lighthouse (mobile): Performance ≥ 95, Accessibility = 100, Best Practices ≥ 95.
2. axe-core: zero violations. Keyboard-only play is possible. Screen readers announce score, hp and state changes politely.
3. Works on the last 2 versions of Chrome, Edge, Firefox and Safari, iOS Safari 16.4+ and Android Chrome. Verified in CI with Playwright across 3 engines plus a forced Canvas2D run.
4. Deployed as static files (GitHub Pages or Netlify). An itch.io single-file build is produced by the export pipeline.
