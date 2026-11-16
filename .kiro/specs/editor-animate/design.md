# Design: Editor Animate Mode

## Timeline
- The model is `TimelineNode` from the AST. Commands: `addTrack`, `setKey`, `moveKeys`, `deleteKeys`, `setTimelineProps`.
- Rendering: the track names column is a DOM list. The keyframe area is a Canvas2D grid at device pixels (fast for large timelines) with an ARIA grid overlay for the focused cell only (roving), so screen readers announce "ghost y, frame 4, key value -2".
- The playhead is a DOM element moved with a transform (no layout).
- Auto-key hooks the command stack: when record is on and the active mode is Animate, property-set commands at frame F are rewritten into `setKey` commands.
- Onion skin is a stage overlay pass. The runtime renders the node at frames F±n into a scratch target and the editor dithers it (Bayer 50%) in white.

## State machine graph
- Layout data: `{ state: { x, y } }` saved in a `// @editor { ... }` trailing comment block in the `.grd`. The printer preserves it.
- SVG edges are orthogonal routed lines with arrowheads. Labels show the condition and an order badge.
- Condition editor: an inline popover with a mini expression parser from `@griddle/lang` for live validation and autocomplete over view-model paths.
- Accessible alternative: a "List" toggle shows a table of states (with timelines) and transitions (from, to, condition, order), all editable.

## Testing
- Property: setKey / moveKeys / deleteKeys followed by undo restores the timeline. Sampling is unchanged by no-op moves.
- Unit: auto-key rewriting; condition parser errors surface inline.
- E2E: keyboard-only edit of a key and a transition; axe on the dock.
- Perf: scrub trace with 50 tracks.
