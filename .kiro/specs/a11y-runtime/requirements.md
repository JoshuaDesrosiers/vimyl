# Requirements: Accessibility Runtime

## Introduction
`@griddle/a11y` makes Griddle content usable by everyone. It mirrors meaningful nodes into a hidden but real DOM for assistive technology, enforces motion and flash safety, and provides input remapping and game-accessibility settings. It runs in every export target.

## Requirements

### R1: Accessible DOM mirror
**User story:** As a screen-reader user, I want pixel UI to expose real controls and values, so that I can understand and operate it.
1. Nodes with an `Accessible` component SHALL be mirrored into a visually hidden DOM subtree positioned over the canvas. Fields: `role` (button, progressbar, text, heading, dialog, checkbox, slider, img, none), `label`, `description`, `announce` (off|polite|assertive), `hidden`.
2. `progressbar`/`slider` SHALL expose `aria-valuenow`, `aria-valuemin` and `aria-valuemax`, bound to the same expression as the node's progress.
3. `text` nodes with `announce` SHALL update a live region only when the bound text changes, debounced to at most 1 announcement per 500 ms per node.
4. Mirror elements SHALL be positioned over the node's on-screen rectangle (scaled), so screen magnifiers and touch exploration line up with the pixels.
5. The mirror SHALL update only dirty nodes, with zero work when nothing changed.

### R2: Focus and activation
1. Mirrored `button`, `checkbox` and `slider` nodes SHALL be focusable in document order, or in `tabIndex` order when set.
2. The focused node SHALL get a visible pixel focus ring drawn by the renderer (2px, palette color chosen for contrast against neighbors).
3. Activating a mirrored control (Enter/Space/click/assistive tech) SHALL set the same inputs as a pointer would (`pressed`, `hovered`, `focused`) so state machines react identically.

### R3: Motion and flash safety
1. The runtime SHALL read `prefers-reduced-motion` and react to changes live. It SHALL expose `player.settings.reducedMotion` (auto|on|off).
2. A global `FlashGuard` SHALL prevent any region from flashing more than 3 times per second (WCAG 2.3.1), covering HitFlash, blink timelines and full-screen effects.
3. Under reduced motion, CameraShake, blinking and strobing SHALL be disabled for components with `respectReducedMotion: true`.

### R4: Game accessibility settings
1. Input actions SHALL be remappable at runtime (keyboard, gamepad), persisted per game via `localStorage` (with try/catch fallback).
2. `player.settings` SHALL include `gameSpeed` (0.5–1.0), `highContrast` (swap to an auto-generated high-contrast palette preset) and `holdToToggle`.
3. Games SHALL pause on `blur` and `visibilitychange` unless opted out.

### R5: Canvas semantics
1. The output canvas SHALL get `role="img"` with `aria-label` from the artboard's `label`, or `role="application"` when the scene has interactive input.
2. An optional on-screen help text (controls) SHALL be exposed via `aria-describedby`.

### R6: Verification
1. axe-core SHALL report zero violations on the demo pages.
2. Keyboard-only Playwright journeys SHALL complete the demo HUD interactions.
3. A property test SHALL confirm that for any sequence of flash requests, starts per region per second are ≤ 3.
