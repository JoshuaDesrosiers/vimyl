# Requirements: User Docs

Markdown docs for people using the studio. The studio renders them on a docs page at `/docs.html`, built separately: Kiro writes only the Markdown.

## R1 Files
1. Write these files in `docs/` at the repo root. Each file starts with one `# Title` line, then a one-sentence summary as a plain paragraph.
   1. `01-getting-started.md`: what the app is (click an element, type short classes); the three-pane layout; the first five minutes (select, `Tab` to add inside, type classes, `Enter`, `:run`); saving with `:w`; `:e!` reloads the sample.
   2. `02-keys.md`: normal-mode keys and bar modes, as tables (key, what it does). Take them from `cmd/keys.ts` and the `:help` text. Include macros, repeat `.`, `/` select-by-class, yank/paste, undo, zoom and the player keys.
   3. `03-class-language.md`: tree expressions (`>`, `+`, `( )`, `*N` repeat, quotes for text); the class categories (layout, space, type, color, motion, content, act, data); the variants `hov: prs: foc: on: dark: lo: mob: tab: desk: sm:`–`2xl:`; arbitrary values `w-[300px]`; Tailwind colors and `/opacity`.
   4. `04-reference.md`: every vocabulary group from `lang/tables.ts`, one `##` per group, with a table of class and meaning. Generate it from the table data. Don't hand-pick.
   5. `05-kits.md`: the built-in `@kits` (name and description) from `tables.ts`, plus how `:def @name …` makes your own.
   6. `06-data-and-interactions.md`:
      - data keys and the Data tab; conditions (`show*K`, `hidden*K!=1`, `on*K==2`, `bg-x*K`); `{K}` interpolation;
      - every `click-` action;
      - swipes, sensitivity and transitions `tr-*`;
      - the event classes (`focus-`, `focus-lost-`, `hover-`, `hover-lost-`, `hold-`, `dbl-`, `seen-`, `after-<ms>-`, `every-<ms>-`, `key-<k>-`, `type-KEY`), with a worked example each;
      - notes: `key-esc` and `key-backspace` override the player keys, and `seen-` counts elements already visible.
   7. `07-motion.md`: `in-*`, `stg`, `dl-`, `dur-`, `loop-*`, `lift`/`shrink`, `draw` on paths, and `lazy`/`lazy-<ms>` (skeleton, stagger, plays on reveal).
   8. `08-your-classes.md`: `:def name classes`, `:def @kit expr`, the Raw tab and user CSS classes such as `.wheel`, the Classes panel's "Yours" filter.
   9. `09-screens-and-style.md`:
      - screens: `:new phone|tablet|desktop|canvas`, `:name`, `:url`, `:size`, `:go`, delete and undo, an empty document;
      - screen drag and resize, `at-x,y` placement;
      - layers panel drag-to-reorder;
      - the Style tab: themes, brand, colors, fonts, corners, images, paths and drawing;
      - lo-fi and hi-fi, light and dark.
   10. `10-commands.md`: every `:` command from `cmd/commands.ts`'s help list, as one table.
2. Plain Markdown only: headings, paragraphs, lists, tables, fenced code with `griddle` as the language for class expressions, and inline code. No HTML, no front matter, no images.
3. Call the product "Griddle". The name may change, so keep it to the title line and the first paragraph of each file where you can.
4. Every class and command shown must exist in the code. Check by grepping. Don't invent any.
5. Do not mention Fernway, the plant shop, or `:e! fernway` anywhere. Examples use the Sketchbook drawing-app sample (its panels, tools, `PANEL`/`GRID`/`PRESSURE` data), or generic UI such as cards, lists, a login form or a settings screen.

## R2 Index
1. `docs/index.json` shall list the files in order: `[{ "file": "01-getting-started.md", "title": "Getting started" }, …]`.
