# Requirements: Editor Animate Mode

## Introduction
Animate mode adds a dock under the stage with a **Timeline** editor (frame-based, hold keys) and a **State machine** graph editor. Both edit the `.grd` AST through commands, and both preview live on the stage.

## Requirements

### R1: Timeline
1. Track list: `node > property` rows with type icons. Add a track from the selected node's animatable properties (x, y, frame, sprite, visible, color, text, and any numeric component field).
2. Frame ruler with timeline length, fps and loop. Out-of-range frames are dithered. Click or drag on the ruler scrubs.
3. Keys are diamonds. Click adds/selects, drag moves (snapped to frames), Delete removes, and Alt+drag duplicates. Box-select keys across tracks.
4. **Auto-key:** with record on, changing a property on the stage or in the inspector writes a key at the playhead.
5. Hold interpolation only: values hold until the next key. Hold spans show as lines.
6. Onion skin: show previous/next N frames of the selected node as 1-bit dithered silhouettes on the stage.
7. Keyboard: `,` / `.` step frames, Home/End jump to the ends, K adds a key, Space plays. All keys are reachable by keyboard (grid navigation).
8. Virtualized for 100+ tracks and 1000+ frames.

### R2: State machine graph
1. Nodes: Entry, Any state (dashed meta nodes), and states showing the timelines they play. Drag to arrange. Positions are saved as editor metadata (in a `.grd` comment block or a sidecar).
2. Draw transitions by dragging from a state's edge. Click a transition to edit its condition (`when` expression with autocomplete over view-model paths, `on` trigger picker, `after end`/`after Nms`).
3. Order of transitions per state is editable (first match wins) and shown as numbers.
4. Live preview highlights the active state (inverted) and the last fired transition (thick line). The inputs side panel shows bound view-model values and Fire buttons for triggers.
5. Validation diagnostics (unreachable state, missing initial, bad reference) appear inline on nodes and edges.
6. Keyboard: Tab cycles nodes and edges, arrow keys nudge positions, Enter edits, Delete removes. The graph has an accessible list view alternative (states and transitions as a table).

### R3: Preview
1. Timeline preview plays the selected timeline alone. Machine preview runs the full machine with data from the Data panel.
2. Scrubbing pauses playback. Stop restores the rest pose.

### R4: Performance
1. Scrubbing updates the stage within 16 ms on a 50-track timeline.
2. Graph rendering uses SVG with `shape-rendering: crispEdges` and re-renders only changed elements.
