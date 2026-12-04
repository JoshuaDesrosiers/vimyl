# Vimyl

**Design by typing. Vim, meet design.**

Vimyl is a keystroke-first UI prototyper. You click an element and type short classes. You grow whole screens in one line. You wire them up with data, then press `:run` and click through a working prototype. No mouse-dragging, no code to write.

**Try it:** https://vyml-type.web.app · **Docs:** https://vyml-type.web.app/docs · **Code:** https://github.com/JoshuaDesrosiers/vimyl

Built for **Kiroween 2026**, Frankenstein category, with [Kiro](https://kiro.dev). Specs and steering live in [`.kiro/`](.kiro); see [KIRO.md](KIRO.md) for how Kiro built it.

---

## The creature

Vimyl stitches four tools that were never meant to meet into one body:

| Part | Borrowed from | In Vimyl |
|---|---|---|
| Modal keys | Vim | Normal mode walks the tree (`hjkl`, `dd`, `yy p`, `.`, macros `qa…q @a`), and a bar opens to type (`Tab` inside, `o` after, `:` command) |
| Utility classes | Tailwind | `col gap-4 p-6 bg-zinc-900 r-2xl hov:lift` styles anything, with Tailwind's colours and `/opacity` |
| Tree abbreviations | Emmet | `row > (atool > ico-brush) + (atool > ico-layers)` builds many elements in one line, and `*4` repeats |
| Cards that react to data | HyperCard | `click-set-PANEL=2`, `hidden*PANEL!=2`, `{NAME}` make a clickable prototype with no code |

On top of that sit lo-fi and hi-fi rendering, themes, a class maker (`:def`), raw CSS, drawn SVG paths, and a player.

## Highlights

- **Type to build.** Every keystroke previews live, and Enter commits. `Tab` adds inside, `o` adds after, `O` adds before, and `h` steps out to the parent. Before / After / Inside buttons do the same for mouse users.
- **One line, many elements.** `(item on > "Sketching") + (item > "Inking") + (item > "Painting")`
- **Data-driven prototypes.** Clicks and swipes set, toggle and increment values, or jump between screens with transitions. Conditions show, hide or restyle anything: `show*GRID`, `bg-violet-500*GRID`.
- **Event classes.** `hover-`, `focus-`, `focus-lost-`, `hold-`, `dbl-`, `seen-`, `after-2000-`, `every-3000-` and `key-b-` each run any action. `type-NAME` makes text editable and binds it to data.
- **Live-feeling motion.** `in-pop`, `stg` stagger, `loop-spin`, `draw` for paths, and `lazy`: the element shows a shimmering placeholder, then loads in after the others.
- **Your own vocabulary.** `:def atool sz-9 r-lg mid hov:bg-white/10` makes a class, and any `.class` in the Raw CSS tab becomes one too.
- **Screens.** Phone, tablet, desktop and free canvas. Drag screens around, set a desktop screen's address with `:url`, and drag layers to reorder them.
- **Docs built in.** The docs live at `/docs`, with search and colour-coded class examples.

## Quick start

```sh
pnpm install
pnpm dev          # editor on http://localhost:5173
pnpm test         # 112 core tests
pnpm typecheck
pnpm build        # apps/studio/dist: the editor and the docs page
```

Open the editor and press `:run` to play the sample drawing app. Then:
- press `Tab` and type `card p-6 > "Hello"`, then Enter;
- type `:e!` to reload the sample;
- type `:help` to see every key.

## Layout

```
packages/core     @vimyl/core: pure TypeScript, no DOM
  src/lang          lexer, tree expressions, vocabulary tables, compile, validate
  src/data          conditions, {interp}, click/swipe/event actions, run state
  src/doc           document model, tree edits, screens, undo, user classes, save/load
  src/cmd           : commands, normal-mode keys, suggestions
  src/render        screen → HTML + CSS strings, device chrome, base CSS
apps/studio       the editor (Vite + vanilla TypeScript), player and docs page
docs              user docs in Markdown, rendered at /docs
.kiro             steering and the 12 specs Kiro built from
design            the original single-file mockup used as the behaviour reference
```

The core is pure: every edit is a function `state → { state, logs, effects }`, so the studio only renders and handles effects. That is what made the core easy for Kiro to build spec by spec, and easy to test.

## Deploy

Firebase Hosting serves `apps/studio/dist`:

```sh
pnpm build && firebase deploy --only hosting
```

## License

[MIT](LICENSE) © 2026 Joshua Desrosiers
