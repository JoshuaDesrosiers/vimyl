# Design: Studio Editor

## Files (`apps/studio`)
| File | Holds |
|---|---|
| `index.html` | Mockup markup and `<style>`, copied from `design/griddle-type.html` without its `<script>` |
| `src/main.ts` | Boot: load or sample, first render, wire modules |
| `src/store.ts` | The single `EditorState`, `dispatch(step)` (apply state, show logs, run effects, schedule a render), `env` cache |
| `src/canvas.ts` | World render, viewport, selection tag, drag/resize/rename, `at-` drag |
| `src/bar.ts` | Bar input, suggestions, modes, preview, key hints |
| `src/keys.ts` | Global keydown to `normalKey` |
| `src/panels/*.ts` | `layers`, `classes`, `style`, `data`, `raw` |
| `src/player.ts` | Run overlay |
| `src/draw.ts` | Draw overlay |
| `src/effects.ts` | Effect handlers: fit, center, play, run, save, draw, openBar, focusCheat |

## Notes
- **Rendering:** one `requestAnimationFrame`-batched `render()` writes the world HTML, the generated `<style>` (`BASE_CSS` is static, then user CSS, then per-screen CSS) and the panels. Scroll positions inside screens are kept across renders.
- **Animation:** `animIds` gives entrance animations (from `:play`, newly made nodes, and run-mode screen changes) for 2 seconds. The studio owns this timer. Core never replays animations on its own.
- **DOM ids:** the mockup's ids (`#world`, `#vp`, `#pStage`, `#bIn`, …) stay the same, so its CSS works unchanged.
