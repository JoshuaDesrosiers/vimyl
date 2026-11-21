# Requirements: Layer Reorder

The layers panel lets the user drag an element to a new place in the tree. The core provides the move.

## R1 `moveNode(state, id, targetId, where)`
1. `where` is `"before" | "after" | "inside"`. The function shall move the element `id`, with its subtree, so that it sits before or after `targetId` among that node's siblings, or becomes the last child of `targetId` for `"inside"`. It shall return a `Step`.
2. It shall fail with `ok: false`, an error log and the state unchanged, when:
   - `id` or `targetId` is missing;
   - `id` is a screen root;
   - `targetId` is `id` itself or inside `id`'s subtree;
   - `where` is `before` or `after` and `targetId` is a screen root.
3. It may move an element to another screen.
4. It shall push one undo entry, so that `u` restores the old order. It shall select the moved element and clear the multi-selection.
5. If the move changes nothing, because the element is already in that spot, it shall return `ok: true` with no undo entry.
6. It shall not mutate its input. Use the existing `draft`, `find` and `pushUndo` helpers. Export it from `index.ts`.
