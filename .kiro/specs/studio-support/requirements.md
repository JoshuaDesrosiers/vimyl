# Requirements: Studio Support (core)

The pure operations and helpers the editor (`apps/studio`) needs. They fill the gaps between the finished core and the mockup's Style, Data, Raw and Layers panels, the bar, and the drawing tool. They are pure `Step`-returning functions, like the rest of `doc/` and `cmd/`.

Reference: `design/reference/griddle-type.js`. Grep for `renderStyle`, the `sb.addEventListener` handlers, `applyImage`, `applyColor`, `vars`, `radv`, `nameOf`, `iconOf`, `bpOf`, `devIco`, `suggest`, `tokenAt`, `paintBar`, `PAINTRX`, `syncUser`, `syncPaths`, `bindDraw` (pointerup), `renderData`, `setData`, `rawBody` handlers and `vp.addEventListener("pointerup"` (the `at-` drag).

## R1 Document additions
1. `Doc.style` shall be `{ round, btn: "square" | "rounded" | "pill", card, field }`. The defaults are 1, "pill", 20 and 12.
2. `themeVars` shall compute `--r-btn`, `--r-card` and `--r-field` from the style, exactly as the reference `vars`:
   - pill is 999px;
   - square is round×3 px;
   - rounded is round×10 px.
3. `Doc.brand` shall hold per-theme overrides: `Record<themeKey, Theme>`. They are full copies made when the user first edits a theme. `themeVars`, `fontOf` and the role check shall use `brand[theme] ?? THEMES[theme]`.
4. Custom role names shall be valid in `bg-`, `fg-`, `b-`, `bt-` and `bb-`. They come from the keys of the active theme's light palette, so `ROLE` is no longer the only source. Pass the roles through `Env.roles`.
5. `Doc.assets: Record<string, string>` shall hold image data URLs, passed to `Env.assets`, so `src-name` validates and renders.
6. `serialize` and `deserialize` shall keep `style`, `brand` and `assets`. The reference save already has them.

## R2 Edit operations (`doc/edit.ts`)
Each operation returns a `Step` and pushes undo when the document changes.
1. **Look:** `setTheme(state, key)` applies the theme's `mode` (dark when `mode` is "dark", as in `useTheme`).
2. **Brand:** `setRoleColor(state, mode, role, hex)`, `addRole(state, name, hex)` (2–12 lowercase letters, unique) and `removeRole(state, name)` (only non-base roles).
3. **Fonts:** `setFont(state, slot, family)`, where slot is disp, body or btn.
4. **Corners:** `setStyle(state, partial)`.
5. **Images:** `addAsset(state, baseName, url)` returns a unique slug name, as `uniqueName` does. Also `removeAsset(state, name)` and `applyImage(state, ids, name)`, which replaces any `src-` class.
6. **Colors:** `applyColor(state, ids, token)` replaces existing classes that set the same CSS property, as the reference `applyColor`.
7. **Classes:** `removeClassAt(state, id, index)`.
8. **Element CSS:** `setNodeCss(state, id, css)`. When `css` is empty, the field is removed.
9. **Your CSS:** `setUserCss(state, css)`.
10. **Data:** `setData(state, key, value)` and `deleteData(state, key)`.
11. **Screens:** `renameScreen(state, id, name)` ignores empty or unchanged names. `resetScreenSize(state, id)` uses the `DEVS` preset for the screen's device.
12. **Placement:** `setAt(state, id, x, y)` replaces the node's `at-X,Y` class.
13. **Drawing:** `addDrawnPath(state, { name, hostId, points })` takes points in host-local px. It shall follow the reference `bindDraw` pointerup:
    - pad 4 px; simplify with `rdp(…, 1.2)`; smooth with `smoothD`;
    - store `paths[name]` with view box `0 0 w h`;
    - append a node `path-name at-x,y w-[wpx] h-[hpx] sw-3` to the host, and select it.

    WHEN `name` is empty, the name shall be the first free `strokeN`. Built-in path names and invalid names shall fail.

## R3 Helpers (`doc/naming.ts`, `cmd/suggest.ts`)
1. `nameOf(node)`, `iconOf(node)`, `devIco(dev)` and `bpOf(w)` shall match the reference.
2. `vocabFor(state)` shall return `VOCAB`, plus two dynamic groups:
   - a "Yours" group first: user pats, user kits and raw-CSS classes, as in `syncUser`;
   - a "Paths" group after "Canvas", as in `syncPaths`.
3. `suggest({ text, cursor, mode, vocab })` shall return `{ list: { k, d, full? }[], start, end, pre }`. It follows the reference `suggest` and `tokenAt`:
   - in command mode it lists `CMDS` completions;
   - otherwise it lists class completions, with the variant prefix kept;
   - at most 8 results.
4. `paint(text, mode, env)` shall return the highlighted token spans `{ text, cls }[]` for the bar overlay, following `paintBar` and `PAINTRX`:
   - `k-<category>` for valid tokens, `k-bad` otherwise;
   - `k-op` for operators;
   - `k-var` for the variant prefix.
