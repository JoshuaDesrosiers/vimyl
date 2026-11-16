# Requirements: Demo Showcase

## Introduction
`apps/demo` is the public showcase used in the hackathon video and blog post. It proves the pitch: one `.grd` file powers both a polished pixel HUD widget inside a normal web page and a playable mini-platformer, with physics, components, effects and post-processing. It must be fast, work everywhere and be accessible.

## Requirements

### R1: Pages
1. **Landing page:**
   - a hero with the live `examples/hud.grd` HUD bound to page controls (an hp slider, a name input, a Hit button) showing the damage trail and state machine;
   - a "re-skin" row cycling palette presets;
   - a side-by-side of the `.grd` source and the result.
2. **Play page:** the full platformer (`Hud` artboard) with on-screen touch controls on mobile, gamepad support, and an accessible settings panel (remap, game speed, reduced motion, high contrast).
3. **Embed page:** the same widget used three ways (React, web component, plain ESM) to prove portability.

### R2: Content
1. The game: move/jump the ghost, collect gems (score), dodge bats (damage, knockback, HitFlash, CameraShake, damage trail), reach GAME OVER, restart.
2. Difficulty ramps with score via a script field (`Spawner.batChance` rising), demonstrating scripts driving fields.
3. All art lives in `examples/`. No external art or fonts inside artboards (bitmap fonts only). The pages themselves follow the 1-bit + accent design system.

### R3: Quality
1. Lighthouse (mobile): Performance ≥ 95, Accessibility = 100, Best Practices ≥ 95.
2. axe-core: zero violations. Keyboard-only play is possible. Screen readers announce score, hp and state changes politely.
3. Works on the last 2 versions of Chrome, Edge, Firefox and Safari, iOS Safari 16.4+ and Android Chrome. Verified in CI with Playwright across 3 engines plus a forced Canvas2D run.
4. Deployed as static files (GitHub Pages or Netlify). An itch.io single-file build is produced by the export pipeline.
