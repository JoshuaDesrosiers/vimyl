# Design: Lazy Load

- **`lang/compile.ts`:**
  - `Compiled.lazy: number | null`, default null;
  - in `applyTok`: `lazy` gives 350; `/^lazy-(\d{1,5})$/` gives `min(n, 10000)`.
- **`lang/validate.ts`:** add `lazy` to the motion test. **`lang/tables.ts`:** add the two Motion entries.
- **`render/node.ts`:**
  - `Acc.lazy: number`, a counter starting at 0. Wherever an `Acc` is created, initialise it.
  - Hash the node id with a small string hash, for example `h = (h*31 + c) >>> 0`, then take it `% 180`.
  - When `R.lazy !== null`:
    - set `isolation:isolate`;
    - set `position:relative` if the base has no position.
  - When `R.lazy !== null && animating`:
    - don't push `gin-*`;
    - add class `lz`;
    - add `--lz:${R.lazy + acc.lazy++ * 160 + hash(id) % 180}ms` to the inline style, combined with `--stg`.
- **`render/base.css.ts`:** add the rules and keyframes from R3.
- **`doc/model.ts`:** sample edits from R4.
