# Requirements: HTML Render

This spec turns a screen into an HTML string and a CSS string. The studio puts both into the page. Because rendering is pure, the editor canvas, the run player and export all share it.

Reference: `design/reference/griddle-type.js`. Grep for `nodeHTML`, `textHTML`, `vars`, `chrome`, `devHTML`, `decls`, `fontOf`, `srcUrl` and `esc`. The **stylesheet** that gives `.nd`, `.ms`, `.pth`, `gin-*` and `gl-*` their meaning is the `<style>` in `design/griddle-type.html`. Search it for `.dev .nd`, `@keyframes gin-` and `@keyframes gl-`.

## R1 Screen render
1. `renderScreen(screen, opts)` shall return `{ html, css, hidden, fonts }`.
   - `opts` is `{ doc, run, sel?, multi?, state?, match?, tgt?, made?, animIds? }`.
   - `hidden` is the set of node ids that resolved to `display: none`.
   - `fonts` is the set of font families to load.
2. The root markup shall be `<div class="dev dev-{dev}" style="width;height;{theme variables}">{chrome}{nodes}</div>`, matching `devHTML`.
3. **Theme variables:** `--c-*` for each role, from the theme or lo-fi palette; `--f-disp`, `--f-body`, `--f-btn`; `--r-btn`, `--r-card`, `--r-field`. They come from the document's theme, dark flag, lo-fi flag and style, as in `vars`.
4. **Device chrome:** phones get a status bar and home bar (`chrome`). Other devices get none.

## R2 Node render
1. Each node shall render as `<div class="nd …" id="n-{id}" data-id="{id}">`, with the inner content first and then its children.
2. Each node's CSS shall contain:
   - `#n-{id}{base}`;
   - the per-element raw `css`;
   - the state rules `:hover/.pv-hov`, `:active/.pv-prs`, `:focus-within/.pv-foc` and `.pv-on`;
   - the grab handle `::before`.
   All of these match `nodeHTML`.
3. **Content:**
   - text, through `interp` and `esc`; lo-fi text becomes bars, as in `textHTML`;
   - lorem;
   - icons: `ms`, plus `fill` when the icon is solid; in lo-fi, `lico`;
   - path SVGs with `pth`, plus `draw` only when the node is in `animIds`;
   - images: the source image, a placeholder, or a lo-fi cross.
4. **Animation:** entrance animations (`gin-*`) apply only to ids in `opts.animIds`. Loops (`gl-*`) always apply. Timing values and the stagger (`--stg: index×70ms` under `stg` parents) match the reference.
5. **Classes:**
   - `u-{name}` for user classes; `isimg`, `ispath`;
   - in run mode, `act` on elements with actions;
   - in the editor, `is-sel`, `pv-{state}`, `is-multi`, `is-match`, `is-tgt` and `is-new`, from the options.
6. Every attribute value and text shall be HTML-escaped.

## R3 User CSS
1. `renderUserCSS(doc)` shall return `scopeCSS(doc.user.css).css`, ready to put in a `<style>` element.
