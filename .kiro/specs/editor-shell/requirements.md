# Requirements: Editor Shell

## Introduction
`apps/editor` is the Griddle IDE. This spec covers the frame: layout, modes, project files, hierarchy, data panel, assets panel, the schema-driven inspector, the stage (viewport), undo/redo, saving, and play-in-editor. Visual reference: `design/mockup.html`. Rules: `design-system.md` and `quality-bar.md`. Painting, animation and scripting have their own specs.

## Requirements

### R1: Layout & modes
1. The layout SHALL match the mockup: title bar (file tabs, saved state), toolbar (tools, Export, mode switch), left panel, center (space bar, stage, dock or code view), inspector, status bar.
2. Modes Design, Animate and Code SHALL switch without losing selection or scroll positions.
3. Panels SHALL be resizable with keyboard-accessible splitters. Sizes persist per project.
4. There SHALL be no profile, account, invite or agent UI.

### R2: Project files (local-first)
1. Open and save via the File System Access API where available. Fallbacks: download/upload `.zip`, plus an IndexedDB autosave.
2. A project is a folder: `*.grd`, `scripts/*.ts`, imported images.
3. Saving SHALL write canonical `.grd` (printer output) and never reformat untouched scripts.
4. A recovery draft SHALL be written every 2 s while there are unsaved changes.

### R3: Hierarchy
1. An ARIA `tree` with arrow-key navigation, roving tabindex, type-to-select, and expand/collapse.
2. Rows show the type icon, id, bound bolt, component count, `9s` tag and frame count.
3. Drag-and-drop and keyboard (Alt+↑/↓) reorder and reparent, with undo.
4. Context menu: add node, add component, duplicate, delete, create prefab from node.
5. Virtualized when there are more than 200 rows.

### R4: Data panel
1. View models are listed with props. Each prop has a typed control (text input, range for ranged numbers, number input, checkbox, Fire button for triggers).
2. Values edited during play SHALL apply live. Values changed by scripts SHALL reflect back in the panel.
3. Add, rename and delete props, with reference-aware rename across `.grd` bindings and machines.

### R5: Inspector (schema-driven)
1. With nothing selected: artboard settings, palette preset, physics world settings, runtime stats.
2. With a node or prefab: header, transform, type-specific sections, data binding, then **Components**.
3. Component sections SHALL be generated from `ComponentSchema`. No component has hand-written UI. Controls per field type:
   - number/int: numeric input with drag-to-scrub and min/max;
   - bool: checkbox;
   - enum: select;
   - color: palette swatch + select;
   - node/prefab/data/asset: reference picker;
   - vec2: two inputs;
   - list: repeatable rows.
4. Component headers: enable toggle, name, category tag, script link, remove, and a menu with reset, copy values, paste values, move up and move down.
5. "+ Add component" opens a searchable categorized `menu` (Physics, Effects, Behaviour, Camera, Post-processing, Scripts, plus "New script component").
6. Multi-select SHALL edit shared fields, with mixed values shown as `—`.

### R6: Stage
1. Integer zoom (Ctrl+wheel, +/−, Fit), pan (Space+drag / middle mouse), grid at zoom ≥ 6, toggles for colliders and post-fx.
2. Select tool: click selects the topmost node. Shift adds to the selection. Drag moves the selection in whole pixels. Handles resize where the node type allows.
3. The artboard renders through the real `@griddle/runtime` (WebGL2 or Canvas2D), never a separate editor renderer.

### R7: Play-in-editor
1. Play runs the scene in a sandboxed iframe with the same runtime. Stop restores the pre-play state exactly.
2. While playing, inspector and data edits apply live. A "keep changes" action can copy play-mode values back.
3. Space toggles play, Esc stops, and the status bar shows the machine state and entity count.

### R8: Undo/redo
1. Every document mutation SHALL go through a command stack with Ctrl+Z / Ctrl+Shift+Z, including paint strokes (one stroke = one command), field edits (coalesced while scrubbing) and hierarchy changes.

### R9: Quality
1. Input-to-paint latency ≤ 16 ms. Panel updates are fine-grained (signals). Cold load ≤ 2 s.
2. axe-core: zero violations. Full keyboard operation. Live-region announcements for save, play/stop, state change and errors.
