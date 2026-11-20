# Design: HTML Render

## Files (`packages/core/src/render`)
| File | Holds |
|---|---|
| `escape.ts` | `esc` |
| `theme-vars.ts` | `themeVars(doc, dark, lofi)`, `fontOf` |
| `chrome.ts` | `chrome(screen)` |
| `node.ts` | `renderNode` (recursive; collects CSS, hidden ids and fonts) |
| `screen.ts` | `renderScreen`, `renderUserCSS` |
| `base.css.ts` | `BASE_CSS`: the canvas rules from the mockup `<style>` (`.dev`, `.nd`, `.ms`, `.pth`, `.tx`, lo-fi bars, `gin-*`/`gl-*` keyframes, `.pv-*`, `.act`), copied as one string |

## Notes
- **Context:** the compile context is `{ ...env(state), dark, lofi, dev, w, data, style }`. The renderer receives `doc`. It gets `env` from spec 3's `env()`, passing a state built from the doc.
- **No globals:** the reference reads `HIDDEN`, `S` and `VIEW` as globals. Here they are options and return values.
- **Fonts:** `ensureFont` side effects become the returned `fonts` set. Lo-fi returns none.
- **Exporting:** `BASE_CSS`, `renderUserCSS` and every screen's `css` together make a standalone, exportable page.
