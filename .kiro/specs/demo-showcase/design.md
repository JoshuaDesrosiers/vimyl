# Design: Demo Showcase

## Structure
```
apps/demo/
  index.html      landing: hero HUD, re-skin row, source vs result
  play.html       platformer + touch controls + settings dialog
  embed.html      React / <griddle-player> / ESM side by side
  src/            small vanilla TS + one React island for embed.html
```
- Vite multi-page build. Each page loads only the runtime chunks it needs. The landing page does not ship physics, because the HUD widget doesn't use it.
- Touch controls are an on-screen pad drawn by a small Griddle artboard (`controls.grd`) whose buttons are `Accessible { role: button }` and map to input actions.
- The settings dialog is a native `<dialog>` styled with the design tokens. It drives `player.settings`.

## Difficulty ramp
`Spawner.ts` gets `@field rampPerScore = 0.002`, and `batChance = min(0.7, base + score * ramp)`. This is visible in the inspector when the demo project is opened in the editor.

## Testing
Lighthouse CI on built pages; Playwright journeys (keyboard play to GAME OVER, touch emulation on mobile Safari, Canvas2D forced); axe.
