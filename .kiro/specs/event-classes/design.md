# Design: Event Classes

- **`types.ts`:** export `EventOn` and `CompiledEvent`. Add `events` and `bind` to `Compiled`. Initialise them wherever a `Compiled` is created.
- **`lang/compile.ts`:**
  - One regex block placed before the variant handling.
  - Order: `focus-lost-`, `hover-lost-`, `after-(\d+)-`, `every-(\d+)-`, `key-([a-z0-9]+)-`, then `(focus|hover|hold|dbl|seen)-`, then `type-(KEY)`.
  - Check every action with `actOk`. Check that `every` has `ms >= 100`.
  - Check the key name against R1.1.
- **`lang/validate.ts`:** extend the `act` regex.
- **`lang/tables.ts`:** add the Interaction entries.
- **`data/run.ts`:** add `eventActions`, `keyName` and `bindText`. Export them from `index.ts`.
- **`render/node.ts`:**
  - In run mode, add class `ev` and `tabindex` as in R3.1.
  - Bind rendering lives in the content renderer that draws text. Pass it `opts.run` and `run.data` through `ctx` or `opts`, whichever the code already uses for `{interp}`.
- **`render/base.css.ts`:** add the two rules.
- **`doc/model.ts`:** sample edits.
