# Tasks: HTML Render

- [x] 1. `escape.ts`, `theme-vars.ts` and `chrome.ts`.
  - _R1.3, R1.4, R2.6_
- [x] 2. `node.ts` and `screen.ts`.
  - _R1, R2, R3_
- [x] 3. `base.css.ts`: copy the canvas rules from the `<style>` in `design/griddle-type.html`. Grep for the selectors listed in design.md and copy those blocks only.
  - _R2_
- [x] 4. One test file, `render/render.test.ts`, covering:
  - rendering the sample Home screen: it contains `id="n-`, has a `--c-pri` variable and no `undefined`;
  - `hidden*!X` lands in `hidden`;
  - `hov:bg-pri` gives a `:hover` rule;
  - lo-fi text renders as bars;
  - a path renders with `draw` only when its id is in `animIds`;
  - `<b>` inside text is escaped.
  - Export from `index.ts`, then run the tests and `pnpm typecheck`.
