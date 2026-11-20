# Tasks: Lazy Load

- [x] 1. Token: compile, validate and table entries.
  - _R1_
- [x] 2. Render: the `Acc` counter, the `lz` class, the `--lz` style, position and isolation, skipping `in-*`. Then the base CSS.
  - _R2, R3_
- [x] 3. Add `lazy` to the samples.
  - _R4_
- [x] 4. Tests, added to the existing files, nothing more:
  - `lazy` and `lazy-1200` are valid motion tokens;
  - render with two lazy siblings in `animIds` gives `lz` on both, and their `--lz` values differ by at least 160ms;
  - without `animIds` there is no `lz`, but `position:relative` is still in the CSS.
  - Then run the tests and `pnpm typecheck` once.
