# Implementation Plan: Runtime Player & React Bindings

- [x] 1. `GriddleBundle` type + binary container encode/decode (property test: round trip)
  - _Requirements: R1.1, R1.2_
- [x] 2. `load()` for string/URL/bundle with diagnostics result
  - _Requirements: R1.1, R1.4_
- [x] 3. Lazy imports for physics and per-component fx chunks
  - _Requirements: R1.3_
- [x] 4. `mount()` + player API (data proxy, fire, on, play/pause/step, destroy)
  - _Requirements: R2.1, R2.2_
- [x] 5. Shared caches across players
  - _Requirements: R2.3_
- [x] 6. Fit modes with ResizeObserver, integer-only
  - _Requirements: R3.1, R3.2_
- [x] 7. `<griddle-player>` web component with data attributes and CustomEvents
  - _Requirements: R4.1, R4.2, R4.3_
- [x] 8. Rewrite `@griddle/react` `<Griddle />` on the player API; SSR-safe
  - _Requirements: R5.1, R5.2_
- [x] 9. Size budgets in CI (an esbuild size test of every piece, placeholder budget pending the owner); cross-browser + sandboxed iframe E2E; mount/destroy leak test
  - _Requirements: R6.1, R6.2, R6.3_
