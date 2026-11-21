# Tasks: Layer Reorder

- [x] 1. `moveNode` in `doc/tree.ts`, exported.
  - _R1_
- [x] 2. Tests, added to the existing tree test file, nothing more:
  - moving the first sibling after the third gives the order 2, 3, 1;
  - moving inside another element, then `u`, restores the tree;
  - moving into its own child fails.
  - Then run the tests and `pnpm typecheck` once.
