# Design: Layer Reorder

- `doc/tree.ts`: add `moveNode`.
  - Do the checks on the input state.
  - Then `draft` and `pushUndo`.
  - Splice the node out of its parent in the draft.
  - Find the target again after the splice, because indices shift when they share a parent.
  - Insert with `placeIn`.
  - Detect the no-op case by comparing the parent id and index before the draft.
