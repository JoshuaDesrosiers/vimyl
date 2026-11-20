# Griddle

**Design by typing. Vim, meet design.**

Griddle is a keystroke-first UI prototyper. Click an element, type short classes (`col gap-4 p-6 bg-card r-2xl`), grow whole screens in one line (`screen > @navbar + (card > img + "Fern")*4`), wire data (`click-toggle-MENU`, `hidden*!MENU`) and press `:run`.

- `packages/core`: `@griddle/core`, the class language, document, data, commands and HTML render. Pure TypeScript.
- `apps/studio`: the editor.
- `design/griddle-type.html`: the working mockup everything is built from.

Built with [Kiro](https://kiro.dev) for Kiroween 2026. Specs and steering live in `.kiro/`.

```sh
pnpm install
pnpm test
pnpm dev
```
