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

## Implementation notes (as built)

### Layout of `apps/editor/src/animate/`
Pure model and logic (no DOM, property-tested): `timeline-model.ts` (edits of a `TimelineNode`), `timeline-ops.ts` (the timeline operations of the command stack), `auto-key.ts`, `animatable.ts`, `grid-layout.ts`, `grid-draw.ts`, `grid-gesture.ts`, `grid-keys.ts`, `machine-model.ts` (layout comment, routing, edits), `machine-live.ts`, `condition.ts`. Controllers with signals: `timeline-controller.ts`, `machine-controller.ts`. React: `AnimateDock`, `TimelinePanel`, `TimelineBody`, `MachinePanel`, `MachineGraph`, `MachineList`, `ConditionEditor`, `InputsPanel`. `state.ts` (signals only) is the one file of the feature in the editor's first load, with `Editor.animate`. Everything else, and `animate.css`, loads the first time Animate mode opens (`center/Dock.tsx` lazy-loads `AnimateDock`), so the first load stays inside its budget (`bundle-budget.test.ts`).

### Commands
`addTrack`, `removeTrack`, `setKey`, `moveKeys` (with `copy`), `deleteKeys` and `setTimelineProps` are operations of `model/ops.ts` (registered by `timeline-ops.ts` when the dock loads, see `registerOps`); each one's inverse is `replaceTimeline` with the old timeline, so undo restores it exactly. The graph edits through `replaceMachine` with a machine built by `machine-model.ts`. A drag of keys, a drag of a state, a burst of arrow keys and a drag on the stage with auto-key on are each one undo step.

### Auto-key
`CommandStack.rewrite` rewrites the operations of every new command (never undo or redo). With record on in Animate mode `autoKey` turns a `setProp` of an animatable property (`at` is `x` and `y`, `size` is `w` and `h`, `text`, `sprite`, `color`, ...) into `setKey` operations at the playhead; a coordinate that did not change is not keyed unless it already has a track. The node's own value is untouched. While recording, a drag on the stage starts from where the scene shows the node at the playhead (`StageController.poseBase`), so it does not jump to the node's own position.

### Pose and rest pose
While the Timeline tab of Animate mode is showing, `StageHost.scrub(name, frame)` writes the held value of every track to the paused scene and draws it with the new `Player.present()` (a redraw that does not evaluate machines, which would overwrite the pose). The pose is re-applied after every redraw and rebuild. Leaving (another tab or mode, stopping the dock) calls `StageController.restorePose()`, which rebuilds the scene from the document: the rest pose is exact, with no stale values to undo.

### Timeline preview and machine preview
Play on the Timeline tab advances the playhead at the timeline's fps (`animate/clock.ts`; `loop` wraps, otherwise it stops on the last frame). Stop returns the playhead to where Play started; scrubbing pauses. Play on the State machine tab runs the stage's player (no scripts, no physics, as everywhere on the stage) with the values of the Data panel, which reach the scene through the normal patches; the dock reads each machine's state and last transition from the scene every frame. Stop rebuilds the scene (the rest pose and the document's defaults). Real play in the editor's frame reports the same through the protocol: the `state` message carries an optional `transition` signature (`from`, `to`, `kind`, `nth`) that `machine-live.ts` maps to the file's transition, because the runtime skips transitions it cannot compile and its indexes are not the file's.

### Timeline grid
The key area is one canvas, sticky inside a native scroller, painted for the visible rows and frames only at device pixels (`grid-draw.ts` fills whole device pixels, black and white). The playhead is a DOM element moved with a transform. The scroller is a `role="grid"` whose one `gridcell` is the keyboard focus (`aria-activedescendant`), named like "ghost frame, frame 4, key value 1". The track names are a virtualized list.

### State machine graph
Positions are saved in one trailing comment of the machine block, `// @editor {"idle":[128,24],...}`, which the printer keeps with the machine's other comments. Edges are routed in `machine-model.ts` (orthogonal, integer points, one lane per parallel edge). Nodes and edges are focusable SVG groups. A transition drawn from a state's port starts as `when false` (it never fires) and its trigger editor opens. Diagnostics come from printing the file, parsing it and running the real validator, filed under the state or transition on each diagnostic's line (`machineProblems`). The condition editor does the same for the text being typed (`condition.ts`): the parser's messages with columns, then the validator's on the file with the condition in place.

### Onion skin
`StageHost.ghostsAt` samples the node at the neighbouring frames (scrubbing the scene, nothing drawn) and returns its rectangle and, for a sprite, the opaque pixels read from the atlas. The overlay draws each as a Bayer 50% checkerboard of whole artboard pixels in white; previous frames use the even squares and next frames the odd ones.

### Deviations
- **Numeric component fields cannot be tracks** (R1.1). The language has `node.prop` tracks only (`grd-language`: the validator rejects anything else) and `@griddle/core` compiles node properties only. Offering component fields needs a new track form in the grammar, validator, printer and core first. The dock offers every property the validator accepts (`animatableProps` in `@griddle/lang`).
- **Onion skins are not rendered into a scratch target.** They are sampled from the scene and the atlas (above): no second render, and the same silhouette the runtime draws.
- **`Player.present()`** is a small runtime addition (the editor needs to draw a pose without evaluating machines).
- The stage grid is **off by default** (the owner's update of `design-system.md`).
- The 16 ms scrub of `R4.1` is asserted in the browser by `e2e/editor/animate.spec.ts` and, on every machine, by `animate-budget.test.ts` (the editor's own JavaScript, 4 ms at p95). On a slow laptop the browser test can fail because drawing any change to the stage with Canvas2D costs more than a frame there (a bare node move plus `present()` shows the same spikes); the budget is not loosened.