# Tasks: Data & Prototype

- [x] 1. `data/actions.ts`: `parseAction` and `applyAction`.
  - _R1_
- [x] 2. `data/run.ts`: `screenBy`, `startRun`, `resolveTap`, `resolveSwipe`, `dataDiff`.
  - _R2, R3, R4_
- [x] 3. One test file, `data/run.test.ts`, covering:
  - toggle, inc on a missing key, `set-K=true`;
  - go and back history;
  - unknown screen;
  - a tap that resolves to the nearest ancestor with actions;
  - a swipe below the threshold, and one above it with `sens 5`;
  - `screenBy` matching a slug.
  - Export from `index.ts`, then run the tests and `pnpm typecheck`.
