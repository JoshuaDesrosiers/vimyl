# Tasks: Art-App Sample & Empty Documents

- [x] 1. Rename the current sample to `fernwayDoc()` and point existing tests at it.
  - _R1.6_
- [x] 2. New `sampleDoc()`: the Studio screen, the user pats and the user CSS. `:e!` and `:e! fernway`.
  - _R1_
- [x] 3. Zero screens: `dropScreen` and `delN` allow the last screen. Guard every function listed in R2.2. `:new` places at 40,40 when empty.
  - _R2_
- [x] 4. Tests, added to the existing files, nothing more:
  - every token in `sampleDoc()` is `valid` under `env(newState(sampleDoc()))`;
  - `renderScreen` of the sample has no `undefined` and hides the three panels while PANEL is 0;
  - dropping the only screen leaves `screens: []`;
  - `:run`, `j` and `Tab` on an empty document don't throw;
  - `:new phone` then works;
  - `u` brings the screen back.
  - Then run the tests and `pnpm typecheck` once.
- [x] 5. R3 settings panel in `sampleDoc()`; extend the existing sample tests to four panels and add one test: in a run, `click-toggle-GRID` on the switch makes the grid overlay visible.
  - _R3_
