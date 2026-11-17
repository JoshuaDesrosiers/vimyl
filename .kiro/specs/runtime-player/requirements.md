# Requirements: Runtime Player & React Bindings

## Introduction
`@griddle/runtime` is what ships to end users. It loads a compiled scene, runs it with the right backend, lazy-loads physics, wires accessibility, and exposes a small imperative API, a `<griddle-player>` web component and `@griddle/react`'s `<Griddle />`.

## Requirements

### R1: Loading
1. `load(source)` SHALL accept a `.grd` string, a URL, or a precompiled `GriddleBundle` (binary JSON produced at export).
2. Precompiled bundles SHALL skip parsing and validation. Parse-on-load SHALL be available for development.
3. Loading SHALL lazy-import `@griddle/physics` only if the scene uses physics components, and `@griddle/fx` only for the fx components used (tree-shaken per component).
4. Load errors SHALL resolve to `{ ok: false, diagnostics }`, never an unhandled rejection.

### R2: Player API
```ts
const player = await mount(canvasOrContainer, bundle, { artboard?: "Hud", backend?: "auto", fit?: "contain" | "integer" | "fixed", autoplay?: true });
player.data("Player").hp = 50;        // view-model access, typed
player.fire("Player.isHurt");
player.on("state", ({ machine, state }) => {});
player.on("event", (name, payload) => {}); // script-emitted events
player.play(); player.pause(); player.step(); player.destroy();
player.settings;                       // a11y + game settings (a11y-runtime spec)
```
1. `data()` SHALL return a typed proxy. Writes SHALL mark bindings dirty without allocation.
2. `destroy()` SHALL release GPU resources, the physics world, listeners and the a11y mirror.
3. Multiple players on one page SHALL share the shader cache and the Rapier module.

### R3: Sizing
1. `fit: "integer"` (default) SHALL pick the largest integer scale that fits the container, re-evaluated on `ResizeObserver`.
2. `fit: "contain"` SHALL allow letterboxing at an integer scale. Non-integer scaling SHALL NOT be offered.

### R4: Web component
1. `<griddle-player src="hud.grd" artboard="Hud"></griddle-player>` SHALL work with zero JS setup beyond importing the module.
2. Attributes SHALL map to options. `data-*` attributes SHALL set view-model values (`data-player-hp="50"`).
3. It SHALL emit DOM `CustomEvent`s (`griddle-state`, `griddle-event`).

### R5: React
1. `<Griddle src artboard data={{ Player: { hp } }} onState onEvent />` SHALL mount once and diff `data` into the player (no remount on prop changes).
2. It SHALL be SSR-safe: it renders an empty sized container on the server and mounts on the client.

### R6: Performance & compatibility
1. Runtime entry (core, render, player) ≤ 40 kB min+gz and the lazy a11y layer ≤ 12 kB (size check in CI). Raised from 25 kB by owner decision on 2026-11-17.
2. Must pass the cross-browser suite (Chromium, Firefox, WebKit, forced Canvas2D).
3. Must work inside sandboxed iframes and without COOP/COEP.
